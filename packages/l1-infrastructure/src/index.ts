import express from "express";
import cors from "cors";
import { Pool } from "pg";
import { Kafka, Producer } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { TOPICS } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4001", 10);

// ── Database ───────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l1_infrastructure",
  max: 20,
});

async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS equipment (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      type          TEXT NOT NULL,
      zone          TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'ONLINE',
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      metadata      JSONB
    );

    CREATE TABLE IF NOT EXISTS power_zones (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      capacity_mw   FLOAT NOT NULL,
      current_mw    FLOAT NOT NULL,
      voltage_v     FLOAT NOT NULL,
      frequency_hz  FLOAT NOT NULL,
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id            TEXT PRIMARY KEY,
      equipment_id  TEXT REFERENCES equipment(id),
      severity      TEXT NOT NULL,
      code          TEXT NOT NULL,
      message       TEXT NOT NULL,
      resolved      BOOLEAN NOT NULL DEFAULT FALSE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_equipment_zone   ON equipment(zone);
    CREATE INDEX IF NOT EXISTS idx_equipment_status ON equipment(status);
    CREATE INDEX IF NOT EXISTS idx_alerts_resolved  ON alerts(resolved);

    INSERT INTO power_zones (id, name, capacity_mw, current_mw, voltage_v, frequency_hz)
    VALUES
      ('pz-1', 'Zone Alpha',  200, 180, 480, 60),
      ('pz-2', 'Zone Beta',   200, 175, 480, 60),
      ('pz-3', 'Zone Gamma',  250, 240, 480, 60),
      ('pz-4', 'Zone Delta',  200, 155, 480, 60),
      ('pz-5', 'Zone Epsilon', 150, 100, 480, 60)
    ON CONFLICT (id) DO NOTHING;
  `);
  console.log("[l1] DB schema ready");
}

// ── Kafka ──────────────────────────────────────────────────────────────────

let producer: Producer;

async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l1-infrastructure",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Publish equipment heartbeat every 30 seconds
  setInterval(async () => {
    try {
      await producer.send({
        topic: TOPICS.L1.EQUIPMENT_STATUS,
        messages: [
          {
            key: "heartbeat",
            value: JSON.stringify({
              eventId: uuidv4(),
              timestamp: new Date().toISOString(),
              layer: "L1",
              source: "l1-infrastructure",
              data: {
                type: "heartbeat",
                cleanroomCount: 12,
                totalPowerMW: 850,
                criticalAlerts: 0,
                onlineEquipment: 48,
              },
            }),
          },
        ],
      });
      console.log("[l1:kafka] Equipment heartbeat published");
    } catch (err) {
      console.error("[l1:kafka] Heartbeat publish failed:", err);
    }
  }, 30_000);

  console.log("[l1:kafka] Producer ready, heartbeat scheduled every 30s");
}

// ── Routes ─────────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json());

// GET /status
app.get("/status", (_req, res) => {
  res.json({
    cleanroomCount: 12,
    totalPowerMW: 850,
    criticalAlerts: 0,
    updatedAt: new Date().toISOString(),
  });
});

// GET /power-zones
app.get("/power-zones", async (_req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT * FROM power_zones ORDER BY name"
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        capacityMW: r.capacity_mw,
        currentMW: r.current_mw,
        voltageV: r.voltage_v,
        frequencyHz: r.frequency_hz,
        utilizationPct: Math.round((r.current_mw / r.capacity_mw) * 100),
        updatedAt: r.updated_at,
      }))
    );
  } catch (err) {
    console.error("[l1] /power-zones error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /equipment/:id
app.get("/equipment/:id", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM equipment WHERE id = $1", [
      req.params.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Equipment not found" });
    const r = rows[0];
    res.json({
      id: r.id,
      name: r.name,
      type: r.type,
      zone: r.zone,
      status: r.status,
      lastSeenAt: r.last_seen_at,
      metadata: r.metadata ?? {},
    });
  } catch (err) {
    console.error("[l1] /equipment/:id error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /health
app.get("/health", async (_req, res) => {
  try {
    const { rows: active } = await db.query(
      "SELECT COUNT(*) AS cnt FROM equipment WHERE status = 'ONLINE'"
    );
    const { rows: alertRows } = await db.query(
      "SELECT COUNT(*) AS cnt FROM alerts WHERE resolved = FALSE AND created_at > NOW() - INTERVAL '24 hours'"
    );
    const { rows: pz } = await db.query(
      "SELECT SUM(current_mw) AS total FROM power_zones"
    );
    res.json({
      status: "HEALTHY",
      activeItems: parseInt(active[0].cnt),
      alerts: parseInt(alertRows[0].cnt),
      throughput24h: parseFloat(pz[0].total ?? "0"),
    });
  } catch (err) {
    console.error("[l1] /health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function main() {
  await initSchema();
  await initKafka();

  app.listen(PORT, () => {
    console.log(`[tcl:l1-infrastructure] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l1-infrastructure] Fatal:", err);
  process.exit(1);
});
