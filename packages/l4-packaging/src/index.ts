import express from "express";
import cors from "cors";
import { initSchema } from "./db.js";
import { initKafka } from "./kafka.js";
import { router } from "./routes.js";
import { initTracing, tracingMiddleware } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4004", 10);

async function main() {
  await initTracing("tcl-l4-packaging");
  await initSchema();
  await initKafka();

  const app = express();
  app.use(cors());
  app.use(tracingMiddleware());
  app.use(express.json());
  app.use("/", router);

  app.listen(PORT, () => {
    console.log(`[tcl:l4-packaging] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l4-packaging] Fatal:", err);
  process.exit(1);
});
