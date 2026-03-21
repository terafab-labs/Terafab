import express from "express";
import cors from "cors";
import { Pool } from "pg";
import { Kafka, Producer } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { TOPICS } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4006", 10);

// ── Database ───────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l6_product",
  max: 20,
});

async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS shipments (
      id            TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL,
      quantity      INT NOT NULL,
      destination   TEXT NOT NULL,
      hw_version    TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'PENDING',
      shipped_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      delivered_at  TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS qualified_inventory (
      chip_id       TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL,
      grade         TEXT NOT NULL,
      teops_score   FLOAT NOT NULL,
      power_w       FLOAT NOT NULL,
      received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      shipped       BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS fleet_telemetry (
      id                    TEXT PRIMARY KEY,
      chip_id               TEXT NOT NULL,
      chip_family           TEXT NOT NULL,
      destination           TEXT NOT NULL,
      inference_latency_ms  FLOAT NOT NULL,
      power_w               FLOAT NOT NULL,
      thermal_throttling    BOOLEAN NOT NULL,
      fsd_version           TEXT NOT NULL,
      uptime_hours          FLOAT NOT NULL,
      recorded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_shipments_dest    ON shipments(destination);
    CREATE INDEX IF NOT EXISTS idx_shipments_status  ON shipments(status);
    CREATE INDEX IF NOT EXISTS idx_inventory_family  ON qualified_inventory(chip_family);
    CREATE INDEX IF NOT EXISTS idx_telemetry_chip    ON fleet_telemetry(chip_id);
    CREATE INDEX IF NOT EXISTS idx_telemetry_dest    ON fleet_telemetry(destination);
  `);
  console.log("[l6] DB schema ready");
}

// ── Kafka ──────────────────────────────────────────────────────────────────

let producer: Producer;

async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l6-product",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L5 chip qualified events to track inventory
  const consumer = kafka.consumer({ groupId: "l6-product" });
  await consumer.connect();
  await consumer.subscribe({
    topic: TOPICS.L5.CHIP_QUALIFIED,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { chipId, chipFamily, grade, teopsScore, powerW } = event.data ?? {};
      if (!chipId) return;
      try {
        await db.query(
          `INSERT INTO qualified_inventory (chip_id, chip_family, grade, teops_score, power_w)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (chip_id) DO NOTHING`,
          [chipId, chipFamily ?? "UNKNOWN", grade ?? "commercial", teopsScore ?? 0, powerW ?? 0]
        );
        console.log(`[l6:kafka] Chip ${chipId} (${chipFamily}) added to qualified inventory`);
      } catch (err) {
        console.error("[l6:kafka] Failed to update inventory:", err);
      }
    },
  });

  console.log("[l6:kafka] Producer ready, subscribed to L5 chip qualified events");
}

async function publishChipShipped(shipment: {
  id: string;
  chipFamily: string;
  quantity: number;
  destination: string;
  hwVersion: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L6.CHIP_SHIPPED,
    messages: [
      {
        key: shipment.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L6",
          source: "l6-product",
          data: {
            shipmentId: shipment.id,
            chipFamily: shipment.chipFamily,
            quantity: shipment.quantity,
            destination: shipment.destination,
            hwVersion: shipment.hwVersion,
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

// GET /shipments
app.get("/shipments", async (req, res) => {
  try {
    const { destination } = req.query;
    let query = "SELECT * FROM shipments WHERE 1=1";
    const params: unknown[] = [];
    if (destination) {
      params.push(destination);
      query += ` AND destination = $${params.length}`;
    }
    query += " ORDER BY shipped_at DESC LIMIT 100";
    const { rows } = await db.query(query, params);
    res.json(rows.map(rowToShipment));
  } catch (err) {
    console.error("[l6] GET /shipments error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /shipments
app.post("/shipments", async (req, res) => {
  try {
    const body = z
      .object({
        chipFamily: z.string(),
        quantity: z.number().int().positive(),
        destination: z.enum(["vehicle", "optimus", "dojo", "robotaxi", "xai"]),
        hwVersion: z.string(),
      })
      .parse(req.body);

    const id = uuidv4();
    await db.query(
      `INSERT INTO shipments (id, chip_family, quantity, destination, hw_version, status)
       VALUES ($1, $2, $3, $4, $5, 'SHIPPED')`,
      [id, body.chipFamily, body.quantity, body.destination, body.hwVersion]
    );

    await publishChipShipped({ id, ...body });

    const { rows } = await db.query(
      "SELECT * FROM shipments WHERE id = $1",
      [id]
    );
    res.status(201).json(rowToShipment(rows[0]));
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    console.error("[l6] POST /shipments error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /fleet/health?destination=
app.get("/fleet/health", async (req, res) => {
  try {
    const destination = String(req.query.destination ?? "");
    const { rows } = await db.query(
      `SELECT
         destination,
         COUNT(*) AS total_chips,
         AVG(inference_latency_ms) AS avg_latency_ms,
         AVG(power_w) AS avg_power_w,
         AVG(uptime_hours) AS avg_uptime_hours,
         SUM(CASE WHEN thermal_throttling THEN 1 ELSE 0 END) AS throttling_count
       FROM fleet_telemetry
       WHERE ($1 = '' OR destination = $1)
         AND recorded_at > NOW() - INTERVAL '24 hours'
       GROUP BY destination`,
      [destination]
    );
    res.json(
      rows.map((r) => ({
        destination: r.destination,
        totalChips: parseInt(r.total_chips),
        avgLatencyMs: parseFloat(r.avg_latency_ms ?? "0"),
        avgPowerW: parseFloat(r.avg_power_w ?? "0"),
        avgUptimeHours: parseFloat(r.avg_uptime_hours ?? "0"),
        throttlingCount: parseInt(r.throttling_count),
      }))
    );
  } catch (err) {
    console.error("[l6] GET /fleet/health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /fleet/telemetry?chipId=
app.get("/fleet/telemetry", async (req, res) => {
  try {
    const chipId = String(req.query.chipId ?? "");
    const { rows } = await db.query(
      `SELECT * FROM fleet_telemetry
       WHERE ($1 = '' OR chip_id = $1)
       ORDER BY recorded_at DESC LIMIT 50`,
      [chipId]
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        chipId: r.chip_id,
        chipFamily: r.chip_family,
        destination: r.destination,
        inferenceLatencyMs: r.inference_latency_ms,
        powerW: r.power_w,
        thermalThrottling: r.thermal_throttling,
        fsdVersion: r.fsd_version,
        uptimeHours: r.uptime_hours,
        recordedAt: r.recorded_at,
      }))
    );
  } catch (err) {
    console.error("[l6] GET /fleet/telemetry error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /supply/forecast?weeks=
app.get("/supply/forecast", async (req, res) => {
  try {
    const weeks = Math.max(1, Math.min(52, parseInt(String(req.query.weeks ?? "12"), 10)));

    const { rows: inventory } = await db.query(
      `SELECT chip_family, COUNT(*) AS available
       FROM qualified_inventory
       WHERE shipped = FALSE
       GROUP BY chip_family`
    );
    const inventoryMap: Record<string, number> = {};
    for (const r of inventory) {
      inventoryMap[r.chip_family] = parseInt(r.available);
    }

    const forecast = Array.from({ length: weeks }, (_, i) => {
      const weekNum = i + 1;
      const weekStart = new Date();
      weekStart.setDate(weekStart.getDate() + i * 7);
      // Mock production ramp: starts at current inventory and grows ~5% per week
      const ai5 = Math.round((inventoryMap["AI5"] ?? 1200) * Math.pow(1.05, i));
      const ai6 = Math.round((inventoryMap["AI6"] ?? 300) * Math.pow(1.08, i));
      return {
        week: weekNum,
        weekStarting: weekStart.toISOString().split("T")[0],
        ai5ProjectedUnits: ai5,
        ai6ProjectedUnits: ai6,
        totalProjectedUnits: ai5 + ai6,
        confidence: weekNum <= 4 ? "HIGH" : weekNum <= 8 ? "MEDIUM" : "LOW",
      };
    });

    res.json(forecast);
  } catch (err) {
    console.error("[l6] GET /supply/forecast error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /health
app.get("/health", async (_req, res) => {
  try {
    const { rows: active } = await db.query(
      "SELECT COUNT(*) AS cnt FROM shipments WHERE status = 'SHIPPED' AND shipped_at > NOW() - INTERVAL '24 hours'"
    );
    const { rows: inventory } = await db.query(
      "SELECT COUNT(*) AS cnt FROM qualified_inventory WHERE shipped = FALSE"
    );
    const { rows: throughput } = await db.query(
      "SELECT SUM(quantity) AS total FROM shipments WHERE shipped_at > NOW() - INTERVAL '24 hours'"
    );
    res.json({
      status: "HEALTHY",
      activeItems: parseInt(inventory[0].cnt),
      alerts: 0,
      throughput24h: parseInt(throughput[0].total ?? "0"),
    });
  } catch (err) {
    console.error("[l6] /health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Helpers ────────────────────────────────────────────────────────────────

function rowToShipment(r: Record<string, unknown>) {
  return {
    id: r.id,
    chipFamily: r.chip_family,
    quantity: r.quantity,
    destination: r.destination,
    hwVersion: r.hw_version,
    status: r.status,
    shippedAt: r.shipped_at,
    deliveredAt: r.delivered_at,
  };
}

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function main() {
  await initSchema();
  await initKafka();

  app.listen(PORT, () => {
    console.log(`[tcl:l6-product] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l6-product] Fatal:", err);
  process.exit(1);
});
