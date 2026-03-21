import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishEquipmentAlert } from "./kafka.js";

export const router = Router();

// GET /status
router.get("/status", (_req, res) => {
  res.json({
    cleanroomCount: 12,
    totalPowerMW: 850,
    criticalAlerts: 0,
    updatedAt: new Date().toISOString(),
  });
});

// GET /power-zones
router.get("/power-zones", async (_req, res) => {
  const { rows } = await db.query("SELECT * FROM power_zones ORDER BY name");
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
});

// GET /equipment — list all equipment with optional zone filter
router.get("/equipment", async (req, res) => {
  const { zone, status } = req.query;
  let query = "SELECT * FROM equipment WHERE 1=1";
  const params: unknown[] = [];
  if (zone) { params.push(zone); query += ` AND zone = $${params.length}`; }
  if (status) { params.push(status); query += ` AND status = $${params.length}`; }
  query += " ORDER BY name LIMIT 200";
  const { rows } = await db.query(query, params);
  res.json(rows.map(rowToEquipment));
});

// GET /equipment/:id
router.get("/equipment/:id", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM equipment WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Equipment not found" });
  res.json(rowToEquipment(rows[0]));
});

// POST /equipment — register new equipment
router.post("/equipment", async (req, res) => {
  const body = z.object({
    name: z.string(),
    type: z.string(),
    zone: z.string(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    "INSERT INTO equipment (id, name, type, zone, status) VALUES ($1, $2, $3, $4, 'ONLINE')",
    [id, body.name, body.type, body.zone]
  );
  const { rows } = await db.query("SELECT * FROM equipment WHERE id = $1", [id]);
  res.status(201).json(rowToEquipment(rows[0]));
});

// POST /alerts — ingest an equipment alert
router.post("/alerts", async (req, res) => {
  const body = z.object({
    equipmentId: z.string(),
    severity: z.enum(["CRITICAL", "WARNING", "INFO"]),
    code: z.string(),
    message: z.string(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    "INSERT INTO alerts (id, equipment_id, severity, code, message) VALUES ($1, $2, $3, $4, $5)",
    [id, body.equipmentId, body.severity, body.code, body.message]
  );

  await publishEquipmentAlert(body);
  res.status(201).json({ id, ...body, resolved: false });
});

// PATCH /alerts/:id/resolve
router.patch("/alerts/:id/resolve", async (req, res) => {
  const { rows } = await db.query(
    "UPDATE alerts SET resolved = TRUE WHERE id = $1 RETURNING *",
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Alert not found" });
  res.json({ id: rows[0].id, resolved: true });
});

// GET /health
router.get("/health", async (_req, res) => {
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
});

// ── Helpers ────────────────────────────────────────────────────────────────

function rowToEquipment(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    zone: r.zone,
    status: r.status,
    lastSeenAt: r.last_seen_at,
    metadata: r.metadata ?? {},
  };
}
