import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishChipQualified, publishChipRejected } from "./kafka.js";

export const router = Router();

// GET /qualifications
router.get("/qualifications", async (req, res) => {
  const { chipFamily, grade } = req.query;
  let query = "SELECT * FROM qualifications WHERE 1=1";
  const params: unknown[] = [];
  if (chipFamily) { params.push(chipFamily); query += ` AND chip_family = $${params.length}`; }
  if (grade) { params.push(grade); query += ` AND grade = $${params.length}`; }
  query += " ORDER BY tested_at DESC LIMIT 100";
  const { rows } = await db.query(query, params);
  res.json(rows.map(rowToQual));
});

// GET /qualifications/:chipId
router.get("/qualifications/:chipId", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM qualifications WHERE chip_id = $1 ORDER BY tested_at DESC LIMIT 1",
    [req.params.chipId]
  );
  if (!rows[0]) return res.status(404).json({ error: "Qualification not found" });
  res.json(rowToQual(rows[0]));
});

// POST /qualifications
router.post("/qualifications", async (req, res) => {
  const body = z.object({
    chipId: z.string(),
    packageLotId: z.string(),
    chipFamily: z.string(),
    grade: z.enum(["automotive", "industrial", "commercial"]),
    teopsScore: z.number(),
    powerW: z.number(),
    qualified: z.boolean(),
    rejectionReason: z.string().optional(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO qualifications
       (id, chip_id, package_lot_id, chip_family, grade, teops_score, power_w, qualified, rejection_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, body.chipId, body.packageLotId, body.chipFamily, body.grade,
     body.teopsScore, body.powerW, body.qualified, body.rejectionReason ?? null]
  );

  if (body.qualified) {
    await publishChipQualified(body);
  } else {
    await publishChipRejected({ ...body, rejectionReason: body.rejectionReason ?? "FAILED_ATE" });
  }

  const { rows } = await db.query("SELECT * FROM qualifications WHERE id = $1", [id]);
  res.status(201).json(rowToQual(rows[0]));
});

// POST /reliability — record a reliability test (HTOL/ELFR/burn-in)
router.post("/reliability", async (req, res) => {
  const body = z.object({
    chipId: z.string(),
    chipFamily: z.string(),
    testType: z.enum(["HTOL", "ELFR", "BURN_IN", "TEMP_CYCLE", "HAST"]),
    durationHours: z.number().positive(),
    tempMinC: z.number(),
    tempMaxC: z.number(),
    pass: z.boolean(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO reliability_tests
       (id, chip_id, chip_family, test_type, duration_hours, temp_min_c, temp_max_c, pass)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, body.chipId, body.chipFamily, body.testType, body.durationHours, body.tempMinC, body.tempMaxC, body.pass]
  );

  res.status(201).json({ id, ...body });
});

// GET /reliability/stats?chipFamily=
router.get("/reliability/stats", async (req, res) => {
  const chipFamily = String(req.query.chipFamily ?? "");
  const { rows } = await db.query(
    `SELECT
       chip_family,
       COUNT(*) AS total,
       SUM(CASE WHEN qualified THEN 1 ELSE 0 END) AS passed,
       AVG(teops_score) AS avg_teops,
       AVG(power_w) AS avg_power_w
     FROM qualifications
     WHERE ($1 = '' OR chip_family = $1)
     GROUP BY chip_family`,
    [chipFamily]
  );
  res.json(
    rows.map((r) => ({
      chipFamily: r.chip_family,
      total: parseInt(r.total),
      passed: parseInt(r.passed),
      passRatePct: parseInt(r.total) > 0
        ? Math.round((parseInt(r.passed) / parseInt(r.total)) * 100)
        : 0,
      avgTeops: parseFloat(r.avg_teops ?? "0"),
      avgPowerW: parseFloat(r.avg_power_w ?? "0"),
    }))
  );
});

// GET /health
router.get("/health", async (_req, res) => {
  const { rows: active } = await db.query(
    "SELECT COUNT(*) AS cnt FROM qualifications WHERE tested_at > NOW() - INTERVAL '1 hour'"
  );
  const { rows: rejected } = await db.query(
    "SELECT COUNT(*) AS cnt FROM qualifications WHERE qualified = FALSE AND tested_at > NOW() - INTERVAL '24 hours'"
  );
  const { rows: throughput } = await db.query(
    "SELECT COUNT(*) AS cnt FROM qualifications WHERE tested_at > NOW() - INTERVAL '24 hours'"
  );
  res.json({
    status: "HEALTHY",
    activeItems: parseInt(active[0].cnt),
    alerts: parseInt(rejected[0].cnt),
    throughput24h: parseInt(throughput[0].cnt),
  });
});

// ── Helpers ────────────────────────────────────────────────────────────────

function rowToQual(r: Record<string, unknown>) {
  return {
    id: r.id,
    chipId: r.chip_id,
    packageLotId: r.package_lot_id,
    chipFamily: r.chip_family,
    grade: r.grade,
    teopsScore: r.teops_score,
    powerW: r.power_w,
    qualified: r.qualified,
    rejectionReason: r.rejection_reason,
    testedAt: r.tested_at,
  };
}
