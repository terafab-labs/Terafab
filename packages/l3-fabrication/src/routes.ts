import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishWaferLotStarted, publishWaferLotCompleted, publishYieldMeasurement, publishSpcViolation } from "./kafka.js";

export const router = Router();

// GET /lots
router.get("/lots", async (req, res) => {
  const { status, chipFamily } = req.query;
  let query = "SELECT * FROM wafer_lots WHERE 1=1";
  const params: unknown[] = [];
  if (status) { params.push(status); query += ` AND status = $${params.length}`; }
  if (chipFamily) { params.push(chipFamily); query += ` AND chip_family = $${params.length}`; }
  query += " ORDER BY started_at DESC LIMIT 100";
  const { rows } = await db.query(query, params);
  res.json(rows.map(rowToLot));
});

// GET /lots/:id
router.get("/lots/:id", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM wafer_lots WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Lot not found" });
  const lot = rowToLot(rows[0]);
  const { rows: measurements } = await db.query(
    "SELECT * FROM yield_measurements WHERE lot_id = $1 ORDER BY wafer_index",
    [req.params.id]
  );
  res.json({ ...lot, yieldMeasurements: measurements.map(rowToYield) });
});

// POST /lots — start a new wafer lot
router.post("/lots", async (req, res) => {
  const body = z.object({
    chipFamily: z.string(),
    revision: z.string(),
    waferCount: z.number().int().positive(),
    chamberId: z.string(),
  }).parse(req.body);

  const { rows: activeChip } = await db.query(
    "SELECT process_node FROM wafer_lots WHERE chip_family = $1 LIMIT 1",
    [body.chipFamily]
  );
  const processNode = activeChip[0]?.process_node ?? "2nm";

  const id = uuidv4();
  await db.query(
    `INSERT INTO wafer_lots (id, chip_family, revision, wafer_count, process_node, chamber_id, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'IN_PROGRESS')`,
    [id, body.chipFamily, body.revision, body.waferCount, processNode, body.chamberId]
  );

  await publishWaferLotStarted({ id, ...body, processNode });

  const { rows } = await db.query("SELECT * FROM wafer_lots WHERE id = $1", [id]);
  res.status(201).json(rowToLot(rows[0]));
});

// PATCH /lots/:id/recipe
router.patch("/lots/:id/recipe", async (req, res) => {
  const { recipeId } = z.object({ recipeId: z.string() }).parse(req.body);
  const { rows } = await db.query(
    "UPDATE wafer_lots SET recipe_id = $1 WHERE id = $2 RETURNING *",
    [recipeId, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Lot not found" });
  res.json(rowToLot(rows[0]));
});

// PATCH /lots/:id/complete — mark a wafer lot complete and trigger L4
router.patch("/lots/:id/complete", async (req, res) => {
  const { rows } = await db.query(
    "UPDATE wafer_lots SET status = 'COMPLETED', completed_at = NOW() WHERE id = $1 RETURNING *",
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Lot not found" });
  const lot = rows[0];

  await publishWaferLotCompleted({
    id: lot.id,
    chipFamily: lot.chip_family,
    waferCount: lot.wafer_count,
  });

  res.json(rowToLot(lot));
});

// POST /lots/:id/yield — record a yield measurement
router.post("/lots/:id/yield", async (req, res) => {
  const body = z.object({
    waferIndex: z.number().int(),
    yieldPercent: z.number().min(0).max(100),
    diePerWafer: z.number().int(),
    goodDie: z.number().int(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO yield_measurements (id, lot_id, wafer_index, yield_percent, die_per_wafer, good_die)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, req.params.id, body.waferIndex, body.yieldPercent, body.diePerWafer, body.goodDie]
  );

  await publishYieldMeasurement({ lotId: req.params.id, ...body });
  res.status(201).json({ id, lotId: req.params.id, ...body });
});

// GET /yield/summary
router.get("/yield/summary", async (req, res) => {
  const chipFamily = String(req.query.chipFamily ?? "");
  const days = parseInt(String(req.query.days ?? "7"), 10);

  const { rows } = await db.query(
    `SELECT
       AVG(ym.yield_percent)  AS avg_yield,
       SUM(ym.good_die)       AS total_good_die,
       COUNT(DISTINCT wl.id)  AS total_lots,
       COUNT(ym.id)           AS total_wafers
     FROM yield_measurements ym
     JOIN wafer_lots wl ON wl.id = ym.lot_id
     WHERE wl.chip_family = $1
       AND ym.timestamp > NOW() - INTERVAL '${days} days'`,
    [chipFamily]
  );

  const row = rows[0];
  res.json({
    chipFamily,
    periodDays: days,
    avgYieldPercent: parseFloat(row.avg_yield ?? "0"),
    totalGoodDie: parseInt(row.total_good_die ?? "0"),
    totalWafers: parseInt(row.total_wafers ?? "0"),
    trendDirection: "FLAT", // TODO: compute from time-series slope
  });
});

// GET /health
router.get("/health", async (_req, res) => {
  const { rows } = await db.query(
    "SELECT COUNT(*) AS active FROM wafer_lots WHERE status = 'IN_PROGRESS'"
  );
  const { rows: alerts } = await db.query(
    "SELECT COUNT(*) AS cnt FROM spc_violations WHERE timestamp > NOW() - INTERVAL '24 hours'"
  );
  const { rows: throughput } = await db.query(
    `SELECT SUM(wafer_count) AS wph FROM wafer_lots
     WHERE completed_at > NOW() - INTERVAL '24 hours'`
  );
  res.json({
    status: "HEALTHY",
    activeItems: parseInt(rows[0].active),
    alerts: parseInt(alerts[0].cnt),
    throughput24h: parseFloat(throughput[0].wph ?? "0"),
  });
});

// ── Helpers ───────────────────────────────────────────────────────────────

function rowToLot(row: Record<string, unknown>) {
  return {
    id: row.id,
    chipFamily: row.chip_family,
    revision: row.revision,
    waferCount: row.wafer_count,
    processNode: row.process_node,
    chamberId: row.chamber_id,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    yieldMeasurements: [],
  };
}

function rowToYield(row: Record<string, unknown>) {
  return {
    id: row.id,
    lotId: row.lot_id,
    waferIndex: row.wafer_index,
    yieldPercent: row.yield_percent,
    diePerWafer: row.die_per_wafer,
    goodDie: row.good_die,
    timestamp: row.timestamp,
  };
}
