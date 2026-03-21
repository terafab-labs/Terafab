import express from "express";
import cors from "cors";
import { initSchema } from "./db.js";
import { initKafka } from "./kafka.js";
import { router } from "./routes.js";

const PORT = parseInt(process.env.PORT ?? "4006", 10);

async function main() {
  await initSchema();
  await initKafka();

  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use("/", router);

  app.listen(PORT, () => {
    console.log(`[tcl:l6-product] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l6-product] Fatal:", err);
  process.exit(1);
});
