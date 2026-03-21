import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishPackageLotStarted, publishPackageLotCompleted, publishInterposerReady, publishStackBonded } from "./kafka.js";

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
      checkedAt: c.checked_at as string,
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

// ── Interposer tracking ─────────────────────────────────────────────────────

// POST /lots/:id/interposers — register an interposer for a package lot
router.post("/lots/:id/interposers", async (req, res) => {
  const body = z.object({
    interposerType: z.enum(["silicon", "organic", "glass"]),
    layerCount: z.number().int().positive(),
    bumpPitchUm: z.number().positive(),
  }).parse(req.body);

  const { rows: lot } = await db.query("SELECT id FROM package_lots WHERE id = $1", [req.params.id]);
  if (!lot[0]) return res.status(404).json({ error: "Package lot not found" });

  const id = uuidv4();
  await db.query(
    `INSERT INTO interposers (id, package_lot_id, interposer_type, layer_count, bump_pitch_um)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, req.params.id, body.interposerType, body.layerCount, body.bumpPitchUm]
  );

  const { rows } = await db.query("SELECT * FROM interposers WHERE id = $1", [id]);
  res.status(201).json(rowToInterposer(rows[0]));
});

// GET /lots/:id/interposers — list interposers for a package lot
router.get("/lots/:id/interposers", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM interposers WHERE package_lot_id = $1 ORDER BY created_at",
    [req.params.id]
  );
  res.json(rows.map(rowToInterposer));
});

// PATCH /interposers/:id/ready — mark interposer ready, publish INTERPOSER_READY
router.patch("/interposers/:id/ready", async (req, res) => {
  const { rows } = await db.query(
    `UPDATE interposers SET status = 'READY', ready_at = NOW() WHERE id = $1 AND status = 'FABRICATING' RETURNING *`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "Interposer not found or already past FABRICATING" });

  const interposer = rows[0];
  await publishInterposerReady({
    id: interposer.id,
    packageLotId: interposer.package_lot_id,
    interposerType: interposer.interposer_type,
    layerCount: interposer.layer_count,
    bumpPitchUm: interposer.bump_pitch_um,
  });

  res.json(rowToInterposer(interposer));
});

// ── Chiplet bond pipeline ────────────────────────────────────────────────────

// POST /lots/:id/bonds — record a chiplet bond result
router.post("/lots/:id/bonds", async (req, res) => {
  const body = z.object({
    interposerId: z.string().optional(),
    chipletIndex: z.number().int().min(0),
    bondType: z.enum(["microbump", "hybrid_bonding", "TSV"]),
    shearStrengthMpa: z.number().positive(),
    alignmentErrorNm: z.number().min(0),
    pass: z.boolean(),
  }).parse(req.body);

  const { rows: lot } = await db.query("SELECT id FROM package_lots WHERE id = $1", [req.params.id]);
  if (!lot[0]) return res.status(404).json({ error: "Package lot not found" });

  const id = uuidv4();
  await db.query(
    `INSERT INTO chiplet_bonds
       (id, package_lot_id, interposer_id, chiplet_index, bond_type, shear_strength_mpa, alignment_error_nm, pass)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, req.params.id, body.interposerId ?? null, body.chipletIndex,
     body.bondType, body.shearStrengthMpa, body.alignmentErrorNm, body.pass]
  );

  // If any bond was just recorded, publish STACK_BONDED with aggregate pass status
  const { rows: allBonds } = await db.query(
    "SELECT pass FROM chiplet_bonds WHERE package_lot_id = $1",
    [req.params.id]
  );
  const allPass = allBonds.every((b) => b.pass);
  await publishStackBonded({
    packageLotId: req.params.id,
    interposerId: body.interposerId ?? null,
    bondCount: allBonds.length,
    allPass,
  });

  // Mark any linked interposer as BONDED
  if (body.interposerId) {
    await db.query(
      "UPDATE interposers SET status = 'BONDED' WHERE id = $1 AND status = 'READY'",
      [body.interposerId]
    );
  }

  const { rows } = await db.query("SELECT * FROM chiplet_bonds WHERE id = $1", [id]);
  res.status(201).json(rowToBond(rows[0]));
});

// GET /lots/:id/bonds — list all chiplet bonds for a package lot
router.get("/lots/:id/bonds", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM chiplet_bonds WHERE package_lot_id = $1 ORDER BY chiplet_index",
    [req.params.id]
  );
  res.json(rows.map(rowToBond));
});

// GET /stack/summary — aggregate 3D stack assembly stats
router.get("/stack/summary", async (_req, res) => {
  const { rows: interposerStats } = await db.query(`
    SELECT status, COUNT(*) AS count
    FROM interposers
    GROUP BY status
  `);
  const { rows: bondStats } = await db.query(`
    SELECT bond_type, COUNT(*) AS total, SUM(CASE WHEN pass THEN 1 ELSE 0 END) AS passed
    FROM chiplet_bonds
    GROUP BY bond_type
  `);
  const { rows: recentFails } = await db.query(`
    SELECT cb.id, cb.package_lot_id, cb.bond_type, cb.alignment_error_nm, cb.bonded_at
    FROM chiplet_bonds cb
    WHERE cb.pass = FALSE
    ORDER BY cb.bonded_at DESC
    LIMIT 10
  `);
  res.json({
    interposers: interposerStats.reduce((acc, r) => ({ ...acc, [r.status]: parseInt(r.count) }), {}),
    bondYield: bondStats.map((r) => ({
      bondType: r.bond_type,
      total: parseInt(r.total),
      passed: parseInt(r.passed),
      yieldPct: Math.round((parseInt(r.passed) / parseInt(r.total)) * 100),
    })),
    recentBondFailures: recentFails.map(rowToBond),
  });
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

function rowToInterposer(r: Record<string, unknown>) {
  return {
    id: r.id,
    packageLotId: r.package_lot_id,
    interposerType: r.interposer_type,
    layerCount: r.layer_count,
    bumpPitchUm: r.bump_pitch_um,
    status: r.status,
    createdAt: r.created_at as string,
    readyAt: r.ready_at as string,
  };
}

function rowToBond(r: Record<string, unknown>) {
  return {
    id: r.id,
    packageLotId: r.package_lot_id,
    interposerId: r.interposer_id,
    chipletIndex: r.chiplet_index,
    bondType: r.bond_type,
    shearStrengthMpa: r.shear_strength_mpa,
    alignmentErrorNm: r.alignment_error_nm,
    pass: r.pass,
    bondedAt: r.bonded_at as string,
  };
}

function rowToLot(r: Record<string, unknown>) {
  return {
    id: r.id,
    waferLotId: r.wafer_lot_id,
    chipFamily: r.chip_family,
    packageType: r.package_type,
    dieCount: r.die_count,
    status: r.status,
    startedAt: r.started_at as string,
    completedAt: r.completed_at as string,
  };
}
