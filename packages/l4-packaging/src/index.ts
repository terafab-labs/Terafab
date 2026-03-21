import express from "express";
import cors from "cors";
import { Pool } from "pg";
import { Kafka, Producer } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { TOPICS } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4004", 10);

// ── Database ───────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l4_packaging",
  max: 20,
});

async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS package_lots (
      id              TEXT PRIMARY KEY,
      wafer_lot_id    TEXT NOT NULL,
      chip_family     TEXT NOT NULL,
      package_type    TEXT NOT NULL,
      die_count       INT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'QUEUED',
      started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at    TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS thermal_checks (
      id              TEXT PRIMARY KEY,
      package_lot_id  TEXT NOT NULL REFERENCES package_lots(id),
      max_temp_c      FLOAT NOT NULL,
      ambient_temp_c  FLOAT NOT NULL,
      theta_ja        FLOAT NOT NULL,
      pass            BOOLEAN NOT NULL,
      checked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_pkg_lots_status      ON package_lots(status);
    CREATE INDEX IF NOT EXISTS idx_pkg_lots_wafer       ON package_lots(wafer_lot_id);
    CREATE INDEX IF NOT EXISTS idx_thermal_pkg          ON thermal_checks(package_lot_id);
  `);
  console.log("[l4] DB schema ready");
}

// ── Kafka ──────────────────────────────────────────────────────────────────

let producer: Producer;

async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l4-packaging",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L3 wafer lot completions to auto-queue packaging
  const consumer = kafka.consumer({ groupId: "l4-packaging" });
  await consumer.connect();
  await consumer.subscribe({
    topic: TOPICS.L3.WAFER_LOT_COMPLETED,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { lotId, chipFamily } = event.data ?? {};
      console.log(`[l4:kafka] Wafer lot completed — ${chipFamily} (${lotId}), auto-queuing packaging`);
      try {
        const id = uuidv4();
        await db.query(
          `INSERT INTO package_lots (id, wafer_lot_id, chip_family, package_type, die_count, status)
           VALUES ($1, $2, $3, '3D-stack', 1, 'QUEUED')`,
          [id, lotId ?? uuidv4(), chipFamily ?? "UNKNOWN"]
        );
        console.log(`[l4:kafka] Package lot ${id} queued for wafer lot ${lotId}`);
      } catch (err) {
        console.error("[l4:kafka] Failed to queue package lot:", err);
      }
    },
  });

  console.log("[l4:kafka] Producer ready, subscribed to L3 wafer lot completions");
}

async function publishPackageLotStarted(lot: {
  id: string;
  waferLotId: string;
  packageType: string;
  dieCount: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L4.PACKAGE_LOT_STARTED,
    messages: [
      {
        key: lot.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L4",
          source: "l4-packaging",
          data: {
            packageLotId: lot.id,
            waferLotId: lot.waferLotId,
            packageType: lot.packageType,
            dieCount: lot.dieCount,
          },
        }),
      },
    ],
  });
}

// ── Routes ─────────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json());

// GET /lots
app.get("/lots", async (req, res) => {
  try {
    const { status } = req.query;
    let query = "SELECT * FROM package_lots WHERE 1=1";
    const params: unknown[] = [];
    if (status) {
      params.push(status);
      query += ` AND status = $${params.length}`;
    }
    query += " ORDER BY started_at DESC LIMIT 100";
    const { rows } = await db.query(query, params);
    res.json(rows.map(rowToLot));
  } catch (err) {
    console.error("[l4] GET /lots error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /lots/:id
app.get("/lots/:id", async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT * FROM package_lots WHERE id = $1",
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Package lot not found" });
    const lot = rowToLot(rows[0]);
    const { rows: checks } = await db.query(
      "SELECT * FROM thermal_checks WHERE package_lot_id = $1 ORDER BY checked_at",
      [req.params.id]
    );
    res.json({
      ...lot,
      thermalChecks: checks.map((c) => ({
        id: c.id,
        maxTempC: c.max_temp_c,
        ambientTempC: c.ambient_temp_c,
        thetaJA: c.theta_ja,
        pass: c.pass,
        checkedAt: c.checked_at,
      })),
    });
  } catch (err) {
    console.error("[l4] GET /lots/:id error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /lots
app.post("/lots", async (req, res) => {
  try {
    const body = z
      .object({
        waferLotId: z.string(),
        chipFamily: z.string(),
        packageType: z.enum(["2.5D", "3D-stack", "chiplet", "monolithic"]),
        dieCount: z.number().int().positive(),
      })
      .parse(req.body);

    const id = uuidv4();
    await db.query(
      `INSERT INTO package_lots (id, wafer_lot_id, chip_family, package_type, die_count, status)
       VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS')`,
      [id, body.waferLotId, body.chipFamily, body.packageType, body.dieCount]
    );

    await publishPackageLotStarted({
      id,
      waferLotId: body.waferLotId,
      packageType: body.packageType,
      dieCount: body.dieCount,
    });

    const { rows } = await db.query(
      "SELECT * FROM package_lots WHERE id = $1",
      [id]
    );
    res.status(201).json(rowToLot(rows[0]));
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    console.error("[l4] POST /lots error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /health
app.get("/health", async (_req, res) => {
  try {
    const { rows: active } = await db.query(
      "SELECT COUNT(*) AS cnt FROM package_lots WHERE status = 'IN_PROGRESS'"
    );
    const { rows: alerts } = await db.query(
      "SELECT COUNT(*) AS cnt FROM thermal_checks WHERE pass = FALSE AND checked_at > NOW() - INTERVAL '24 hours'"
    );
    const { rows: throughput } = await db.query(
      "SELECT SUM(die_count) AS total FROM package_lots WHERE completed_at > NOW() - INTERVAL '24 hours'"
    );
    res.json({
      status: "HEALTHY",
      activeItems: parseInt(active[0].cnt),
      alerts: parseInt(alerts[0].cnt),
      throughput24h: parseInt(throughput[0].total ?? "0"),
    });
  } catch (err) {
    console.error("[l4] /health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Helpers ────────────────────────────────────────────────────────────────

function rowToLot(r: Record<string, unknown>) {
  return {
    id: r.id,
    waferLotId: r.wafer_lot_id,
    chipFamily: r.chip_family,
    packageType: r.package_type,
    dieCount: r.die_count,
    status: r.status,
    startedAt: r.started_at,
    completedAt: r.completed_at,
  };
}

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function main() {
  await initSchema();
  await initKafka();

  app.listen(PORT, () => {
    console.log(`[tcl:l4-packaging] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l4-packaging] Fatal:", err);
  process.exit(1);
});
