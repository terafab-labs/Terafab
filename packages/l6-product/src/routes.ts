import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishChipShipped } from "./kafka.js";

export const router = Router();

// GET /shipments
router.get("/shipments", async (req, res) => {
  const { destination } = req.query;
  let query = "SELECT * FROM shipments WHERE 1=1";
  const params: unknown[] = [];
  if (destination) { params.push(destination); query += ` AND destination = $${params.length}`; }
  query += " ORDER BY shipped_at DESC LIMIT 100";
  const { rows } = await db.query(query, params);
  res.json(rows.map(rowToShipment));
});

// POST /shipments
router.post("/shipments", async (req, res) => {
  const body = z.object({
    chipFamily: z.string(),
    quantity: z.number().int().positive(),
    destination: z.enum(["vehicle", "optimus", "dojo", "robotaxi", "xai"]),
    hwVersion: z.string(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    "INSERT INTO shipments (id, chip_family, quantity, destination, hw_version, status) VALUES ($1, $2, $3, $4, $5, 'SHIPPED')",
    [id, body.chipFamily, body.quantity, body.destination, body.hwVersion]
  );

  await publishChipShipped({ id, ...body });

  const { rows } = await db.query("SELECT * FROM shipments WHERE id = $1", [id]);
  res.status(201).json(rowToShipment(rows[0]));
});

// POST /fleet/telemetry — ingest a telemetry record from a deployed chip
router.post("/fleet/telemetry", async (req, res) => {
  const body = z.object({
    chipId: z.string(),
    chipFamily: z.string(),
    destination: z.enum(["vehicle", "optimus", "dojo", "robotaxi", "xai"]),
    inferenceLatencyMs: z.number(),
    powerW: z.number(),
    thermalThrottling: z.boolean(),
    fsdVersion: z.string(),
    uptimeHours: z.number(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO fleet_telemetry
       (id, chip_id, chip_family, destination, inference_latency_ms, power_w, thermal_throttling, fsd_version, uptime_hours)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, body.chipId, body.chipFamily, body.destination, body.inferenceLatencyMs,
     body.powerW, body.thermalThrottling, body.fsdVersion, body.uptimeHours]
  );

  res.status(201).json({ id, ...body });
});

// GET /fleet/health?destination=
router.get("/fleet/health", async (req, res) => {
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
});

// GET /fleet/telemetry?chipId=
router.get("/fleet/telemetry", async (req, res) => {
  const chipId = String(req.query.chipId ?? "");
  const { rows } = await db.query(
    `SELECT * FROM fleet_telemetry WHERE ($1 = '' OR chip_id = $1) ORDER BY recorded_at DESC LIMIT 50`,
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
});

// GET /supply/forecast?weeks=
router.get("/supply/forecast", async (req, res) => {
  const weeks = Math.max(1, Math.min(52, parseInt(String(req.query.weeks ?? "12"), 10)));

  const { rows: inventory } = await db.query(
    `SELECT chip_family, COUNT(*) AS available FROM qualified_inventory WHERE shipped = FALSE GROUP BY chip_family`
  );
  const inventoryMap: Record<string, number> = {};
  for (const r of inventory) { inventoryMap[r.chip_family] = parseInt(r.available); }

  const forecast = Array.from({ length: weeks }, (_, i) => {
    const weekNum = i + 1;
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() + i * 7);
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
});

// GET /health
router.get("/health", async (_req, res) => {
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
