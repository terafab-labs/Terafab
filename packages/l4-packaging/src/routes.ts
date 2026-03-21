import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishPackageLotStarted, publishPackageLotCompleted } from "./kafka.js";

export const router = Router();

// GET /lots
router.get("/lots", async (req, res) => {
  const { status } = req.query;
  let query = "SELECT * FROM package_lots WHERE 1=1";
  const params: unknown[] = [];
  if (status) { params.push(status); query += ` AND status = $${params.length}`; }
  query += " ORDER BY started_at DESC LIMIT 100";
  const { rows } = await db.query(query, params);
  res.json(rows.map(rowToLot));
});

// GET /lots/:id
router.get("/lots/:id", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM package_lots WHERE id = $1", [req.params.id]);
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
});

// POST /lots — start a new package lot
router.post("/lots", async (req, res) => {
  const body = z.object({
    waferLotId: z.string(),
    chipFamily: z.string(),
    packageType: z.enum(["2.5D", "3D-stack", "chiplet", "monolithic"]),
    dieCount: z.number().int().positive(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO package_lots (id, wafer_lot_id, chip_family, package_type, die_count, status)
     VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS')`,
    [id, body.waferLotId, body.chipFamily, body.packageType, body.dieCount]
  );

  await publishPackageLotStarted({ id, waferLotId: body.waferLotId, packageType: body.packageType, dieCount: body.dieCount });

  const { rows } = await db.query("SELECT * FROM package_lots WHERE id = $1", [id]);
  res.status(201).json(rowToLot(rows[0]));
});

// PATCH /lots/:id/complete — mark a package lot complete and trigger L5
router.patch("/lots/:id/complete", async (req, res) => {
  const { rows } = await db.query(
    "UPDATE package_lots SET status = 'COMPLETED', completed_at = NOW() WHERE id = $1 RETURNING *",
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Package lot not found" });
  const lot = rows[0];

  await publishPackageLotCompleted({
    id: lot.id,
    waferLotId: lot.wafer_lot_id,
    chipFamily: lot.chip_family,
    dieCount: lot.die_count,
  });

  res.json(rowToLot(lot));
});

// POST /lots/:id/thermal — record a thermal check
router.post("/lots/:id/thermal", async (req, res) => {
  const body = z.object({
    maxTempC: z.number(),
    ambientTempC: z.number(),
    thetaJA: z.number(),
    pass: z.boolean(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    "INSERT INTO thermal_checks (id, package_lot_id, max_temp_c, ambient_temp_c, theta_ja, pass) VALUES ($1, $2, $3, $4, $5, $6)",
    [id, req.params.id, body.maxTempC, body.ambientTempC, body.thetaJA, body.pass]
  );

  res.status(201).json({ id, packageLotId: req.params.id, ...body });
});

// GET /health
router.get("/health", async (_req, res) => {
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
