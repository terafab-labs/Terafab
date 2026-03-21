import express from "express";
import cors from "cors";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { typeDefs } from "./schema.js";
import { resolvers } from "./resolvers.js";
import { createRedisClient } from "./redis.js";
import { initTracing, tracingMiddleware } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4000", 10);

async function main() {
  await initTracing("tcl-gateway");

  const redis = createRedisClient();
  await redis.ping();
  console.log("[tcl:gateway] Redis connected");

  const schema = makeExecutableSchema({ typeDefs, resolvers });

  const server = new ApolloServer({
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

  await server.start();

  const app = express();
  app.use(cors());
  app.use(tracingMiddleware());
  app.use(express.json());

  app.use(
    "/graphql",
    expressMiddleware(server, {
      context: async ({ req }) => ({
        redis,
        authHeader: req.headers.authorization,
      }),
    })
  );

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "tcl-gateway", timestamp: new Date().toISOString() });
  });

  app.listen(PORT, () => {
    console.log(`[tcl:gateway] TeraFab Coordination Layer gateway ready`);
    console.log(`[tcl:gateway]   GraphQL → https://terafab.x.ai/graphql`);
    console.log(`[tcl:gateway]   Health  → https://terafab.x.ai/health`);
  });
}

main().catch((err) => {
  console.error("[tcl:gateway] Fatal startup error:", err);
  process.exit(1);
});
