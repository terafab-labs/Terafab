import express from "express";
import cors from "cors";
import { initSchema } from "./db.js";
import { initKafka } from "./kafka.js";
import { router } from "./routes.js";

const PORT = parseInt(process.env.PORT ?? "4001", 10);

async function main() {
  await initSchema();
  await initKafka();

  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use("/", router);

  app.listen(PORT, () => {
    console.log(`[tcl:l1-infrastructure] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l1-infrastructure] Fatal:", err);
  process.exit(1);
});
