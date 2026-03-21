import http from "http";
import express from "express";
import cors from "cors";
import { WebSocketServer } from "ws";
import { useServer } from "graphql-ws/lib/use/ws";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { typeDefs } from "./schema.js";
import { resolvers } from "./resolvers.js";
import { createRedisClient } from "./redis.js";
import { createPubSub } from "./pubsub.js";
import { startSubscriptionBridge, closeSubscriptionBridge } from "./subscriptions.js";
import { initTracing, tracingMiddleware } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4000", 10);

async function main() {
  await initTracing("tcl-gateway");

  // Set up Redis and PubSub
  const redis = createRedisClient();
  await redis.ping();
  console.log("[tcl:gateway] Redis connected");

  createPubSub();
  console.log("[tcl:gateway] PubSub initialized");

  // Create GraphQL schema
  const schema = makeExecutableSchema({ typeDefs, resolvers });

  // Create Apollo Server
  const apolloServer = new ApolloServer({
    schema,
    introspection: true,
    plugins: [
      {
        async requestDidStart() {
          return {
            async didEncounterErrors({ errors }) {
              errors.forEach((e) => console.error("[tcl:gateway] GraphQL error:", e));
            },
          };
        },
      },
    ],
  });

  await apolloServer.start();

  // Create Express app
  const app = express();
  app.use(cors());
  app.use(tracingMiddleware());
  app.use(express.json());

  // Set up GraphQL endpoint (HTTP + subscriptions)
  app.use(
    "/graphql",
    expressMiddleware(apolloServer, {
      context: async ({ req }) => ({
        redis,
        authHeader: req.headers.authorization,
      }),
    })
  );

  // Health check endpoint
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "tcl-gateway", timestamp: new Date().toISOString() });
  });

  // Create HTTP server to support WebSocket subscriptions
  const httpServer = http.createServer(app);

  // Set up WebSocket server for GraphQL subscriptions
  const wsServer = new WebSocketServer({ server: httpServer, path: "/graphql" });
  useServer({ schema }, wsServer);

  // Start the Kafka → Redis subscription bridge
  await startSubscriptionBridge();

  // Start listening
  httpServer.listen(PORT, () => {
    console.log(`[tcl:gateway] TeraFab Coordination Layer gateway ready`);
    console.log(`[tcl:gateway]   GraphQL (HTTP)  → http://localhost:${PORT}/graphql`);
    console.log(`[tcl:gateway]   GraphQL (WS)    → ws://localhost:${PORT}/graphql`);
    console.log(`[tcl:gateway]   Health          → http://localhost:${PORT}/health`);
  });

  // Handle graceful shutdown
  process.on("SIGINT", async () => {
    console.log("\n[tcl:gateway] Shutting down gracefully...");
    await closeSubscriptionBridge();
    await apolloServer.stop();
    wsServer.close();
    httpServer.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("[tcl:gateway] Fatal startup error:", err);
  process.exit(1);
});
