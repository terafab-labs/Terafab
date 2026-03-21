import { Router } from "express";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";
import { publishTapeoutSubmitted, publishPdkUpdated, publishSimulationResult } from "./kafka.js";

export const router = Router();

// GET /chip-families
router.get("/chip-families", async (_req, res) => {
  const { rows } = await db.query("SELECT * FROM chip_families ORDER BY created_at");
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      processNode: r.process_node,
      latestRevision: r.latest_revision,
      status: r.status,
      teopsTarget: r.teops_target,
    }))
  );
});

// GET /revisions?chipFamily=
router.get("/revisions", async (req, res) => {
  const chipFamily = String(req.query.chipFamily ?? "");
  const { rows } = await db.query(
    `SELECT dr.*, cf.name AS family_name
     FROM design_revisions dr
     JOIN chip_families cf ON cf.id = dr.chip_family
     WHERE ($1 = '' OR cf.name = $1 OR dr.chip_family = $1)
     ORDER BY dr.created_at DESC
     LIMIT 50`,
    [chipFamily]
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      chipFamily: r.chip_family,
      chipFamilyName: r.family_name,
      revision: r.revision,
      author: r.author,
      changeType: r.change_type,
      dfmScore: r.dfm_score,
      notes: r.notes,
      createdAt: r.created_at,
    }))
  );
});

// GET /tapeout/active
router.get("/tapeout/active", async (_req, res) => {
  const { rows } = await db.query(
    `SELECT t.*, cf.name AS family_name
     FROM tapeouts t
     JOIN chip_families cf ON cf.id = t.chip_family
     WHERE t.status = 'ACTIVE'
     ORDER BY t.submitted_at DESC
     LIMIT 1`
  );
  if (!rows[0]) return res.status(404).json({ error: "No active tapeout" });
  const r = rows[0];
  res.json({
    id: r.id,
    chipFamily: r.chip_family,
    chipFamilyName: r.family_name,
    revision: r.revision,
    processNode: r.process_node,
    targetWaferStarts: r.target_wafer_starts,
    status: r.status,
    submittedAt: r.submitted_at,
    completedAt: r.completed_at,
  });
});

// POST /tapeout
router.post("/tapeout", async (req, res) => {
  const body = z.object({
    chipFamily: z.string(),
    revision: z.string(),
    targetWaferStarts: z.number().int().positive(),
  }).parse(req.body);

  const { rows: family } = await db.query(
    "SELECT * FROM chip_families WHERE id = $1 OR name = $1",
    [body.chipFamily]
  );
  if (!family[0]) return res.status(404).json({ error: "Chip family not found" });
  const cf = family[0];

  const id = uuidv4();
  await db.query(
    `INSERT INTO tapeouts (id, chip_family, revision, process_node, target_wafer_starts, status)
     VALUES ($1, $2, $3, $4, $5, 'ACTIVE')`,
    [id, cf.id, body.revision, cf.process_node, body.targetWaferStarts]
  );

  await publishTapeoutSubmitted({
    id,
    chipFamily: cf.name,
    revision: body.revision,
    processNode: cf.process_node,
    targetWaferStarts: body.targetWaferStarts,
  });

  const { rows } = await db.query("SELECT * FROM tapeouts WHERE id = $1", [id]);
  const r = rows[0];
  res.status(201).json({
    id: r.id,
    chipFamily: r.chip_family,
    revision: r.revision,
    processNode: r.process_node,
    targetWaferStarts: r.target_wafer_starts,
    status: r.status,
    submittedAt: r.submitted_at,
  });
});

// POST /revisions — record a design revision
router.post("/revisions", async (req, res) => {
  const body = z.object({
    chipFamily: z.string(),
    revision: z.string(),
    author: z.string(),
    changeType: z.enum(["METAL", "FULL", "ECO", "PDK_UPDATE"]),
    dfmScore: z.number().min(0).max(100).optional(),
    notes: z.string().optional(),
  }).parse(req.body);

  const { rows: family } = await db.query(
    "SELECT * FROM chip_families WHERE id = $1 OR name = $1",
    [body.chipFamily]
  );
  if (!family[0]) return res.status(404).json({ error: "Chip family not found" });

  const id = uuidv4();
  await db.query(
    `INSERT INTO design_revisions (id, chip_family, revision, author, change_type, dfm_score, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, family[0].id, body.revision, body.author, body.changeType, body.dfmScore ?? null, body.notes ?? null]
  );

  const { rows } = await db.query("SELECT * FROM design_revisions WHERE id = $1", [id]);
  const r = rows[0];
  res.status(201).json({
    id: r.id,
    chipFamily: r.chip_family,
    revision: r.revision,
    author: r.author,
    changeType: r.change_type,
    dfmScore: r.dfm_score,
    notes: r.notes,
    createdAt: r.created_at,
  });
});

// ── PDK Version Management ────────────────────────────────────────────────

// GET /pdk-versions?processNode=&status=
router.get("/pdk-versions", async (req, res) => {
  const processNode = String(req.query.processNode ?? "");
  const status = String(req.query.status ?? "");
  const { rows } = await db.query(
    `SELECT * FROM pdk_versions
     WHERE ($1 = '' OR process_node = $1)
       AND ($2 = '' OR status = $2)
     ORDER BY created_at DESC`,
    [processNode, status]
  );
  res.json(rows.map(rowToPdk));
});

// GET /pdk-versions/:id
router.get("/pdk-versions/:id", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM pdk_versions WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "PDK version not found" });
  res.json(rowToPdk(rows[0]));
});

// POST /pdk-versions — register a new PDK version
router.post("/pdk-versions", async (req, res) => {
  const body = z.object({
    version: z.string(),
    processNode: z.string(),
    changelog: z.string().optional(),
  }).parse(req.body);

  const id = uuidv4();
  await db.query(
    `INSERT INTO pdk_versions (id, version, process_node, status, changelog)
     VALUES ($1, $2, $3, 'DRAFT', $4)`,
    [id, body.version, body.processNode, body.changelog ?? null]
  );
  const { rows } = await db.query("SELECT * FROM pdk_versions WHERE id = $1", [id]);
  res.status(201).json(rowToPdk(rows[0]));
});

// PATCH /pdk-versions/:id/release — promote DRAFT → RELEASED, publish event
router.patch("/pdk-versions/:id/release", async (req, res) => {
  const { rows } = await db.query(
    `UPDATE pdk_versions
     SET status = 'RELEASED', released_at = NOW()
     WHERE id = $1 AND status = 'DRAFT'
     RETURNING *`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "PDK version not found or already released" });
  await publishPdkUpdated({
    id: rows[0].id,
    version: rows[0].version,
    processNode: rows[0].process_node,
    changelog: rows[0].changelog,
  });
  res.json(rowToPdk(rows[0]));
});

// PATCH /pdk-versions/:id/deprecate — mark RELEASED → DEPRECATED
router.patch("/pdk-versions/:id/deprecate", async (req, res) => {
  const { rows } = await db.query(
    `UPDATE pdk_versions
     SET status = 'DEPRECATED'
     WHERE id = $1 AND status = 'RELEASED'
     RETURNING *`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: "PDK version not found or not in RELEASED state" });
  res.json(rowToPdk(rows[0]));
});

// ── EDA Tool Webhook ──────────────────────────────────────────────────────

// POST /eda/webhook — ingest simulation results from Cadence/Synopsys EDA tools
router.post("/eda/webhook", async (req, res) => {
  const body = z.object({
    tool: z.enum(["Cadence", "Synopsys", "Ansys", "Mentor"]),
    chipFamily: z.string(),
    revision: z.string(),
    simType: z.enum(["timing", "power", "signal_integrity", "thermal", "drc", "lvs", "full_chip"]),
    powerW: z.number().optional(),
    frequencyGhz: z.number().optional(),
    passed: z.boolean(),
    metrics: z.record(z.unknown()).optional(),
  }).parse(req.body);

  const { rows: family } = await db.query(
    "SELECT * FROM chip_families WHERE id = $1 OR name = $1",
    [body.chipFamily]
  );
  if (!family[0]) return res.status(404).json({ error: "Chip family not found" });

  const id = uuidv4();
  const metrics = body.metrics ?? {};
  await db.query(
    `INSERT INTO simulation_results
       (id, chip_family, revision, tool, sim_type, power_w, frequency_ghz, passed, metrics)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id, family[0].id, body.revision, body.tool, body.simType,
      body.powerW ?? null, body.frequencyGhz ?? null, body.passed,
      JSON.stringify(metrics),
    ]
  );

  await publishSimulationResult({
    id,
    chipFamily: family[0].name,
    revision: body.revision,
    tool: body.tool,
    simType: body.simType,
    powerW: body.powerW ?? null,
    frequencyGhz: body.frequencyGhz ?? null,
    passed: body.passed,
    metrics,
  });

  res.status(201).json({
    id,
    chipFamily: family[0].name,
    revision: body.revision,
    tool: body.tool,
    simType: body.simType,
    powerW: body.powerW ?? null,
    frequencyGhz: body.frequencyGhz ?? null,
    passed: body.passed,
    metrics,
  });
});

// GET /eda/simulations?chipFamily=&revision=&simType=
router.get("/eda/simulations", async (req, res) => {
  const chipFamily = String(req.query.chipFamily ?? "");
  const revision = String(req.query.revision ?? "");
  const simType = String(req.query.simType ?? "");
  const { rows } = await db.query(
    `SELECT sr.*, cf.name AS family_name
     FROM simulation_results sr
     JOIN chip_families cf ON cf.id = sr.chip_family
     WHERE ($1 = '' OR cf.name = $1 OR sr.chip_family = $1)
       AND ($2 = '' OR sr.revision = $2)
       AND ($3 = '' OR sr.sim_type = $3)
     ORDER BY sr.created_at DESC
     LIMIT 100`,
    [chipFamily, revision, simType]
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      chipFamily: r.chip_family,
      chipFamilyName: r.family_name,
      revision: r.revision,
      tool: r.tool,
      simType: r.sim_type,
      powerW: r.power_w,
      frequencyGhz: r.frequency_ghz,
      passed: r.passed,
      metrics: r.metrics,
      createdAt: r.created_at,
    }))
  );
});

// GET /health
router.get("/health", async (_req, res) => {
  const { rows: active } = await db.query(
    "SELECT COUNT(*) AS cnt FROM tapeouts WHERE status = 'ACTIVE'"
  );
  const { rows: revisions } = await db.query(
    "SELECT COUNT(*) AS cnt FROM design_revisions WHERE created_at > NOW() - INTERVAL '24 hours'"
  );
  const { rows: failedSims } = await db.query(
    "SELECT COUNT(*) AS cnt FROM simulation_results WHERE passed = FALSE AND created_at > NOW() - INTERVAL '24 hours'"
  );
  res.json({
    status: "HEALTHY",
    activeItems: parseInt(active[0].cnt),
    alerts: parseInt(failedSims[0].cnt),
    throughput24h: parseInt(revisions[0].cnt),
  });
});

// ── Helpers ───────────────────────────────────────────────────────────────

function rowToPdk(r: Record<string, unknown>) {
  return {
    id: r.id,
    version: r.version,
    processNode: r.process_node,
    status: r.status,
    changelog: r.changelog,
    releasedAt: r.released_at,
    createdAt: r.created_at,
  };
}
