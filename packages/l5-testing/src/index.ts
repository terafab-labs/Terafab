import express from "express";
import cors from "cors";
import { initSchema } from "./db.js";
import { initKafka } from "./kafka.js";
import { router } from "./routes.js";
import { initTracing, tracingMiddleware } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4005", 10);

async function main() {
  await initTracing("tcl-l5-testing");
  await initSchema();
  await initKafka();

  const app = express();
  app.use(cors());
  app.use(tracingMiddleware());
  app.use(express.json());
  app.use("/", router);

  app.listen(PORT, () => {
    console.log(`[tcl:l5-testing] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l5-testing] Fatal:", err);
  process.exit(1);
});
