import express from "express";
import cors from "cors";
import { Pool } from "pg";
import { Kafka, Producer } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { TOPICS } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4002", 10);

// ── Database ───────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l2_design",
  max: 20,
});

async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS chip_families (
      id                TEXT PRIMARY KEY,
      name              TEXT NOT NULL UNIQUE,
      process_node      TEXT NOT NULL,
      latest_revision   TEXT NOT NULL,
      status            TEXT NOT NULL DEFAULT 'ACTIVE',
      teops_target      FLOAT NOT NULL,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS design_revisions (
      id            TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL REFERENCES chip_families(id),
      revision      TEXT NOT NULL,
      author        TEXT NOT NULL,
      change_type   TEXT NOT NULL,
      dfm_score     FLOAT,
      notes         TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tapeouts (
      id                   TEXT PRIMARY KEY,
      chip_family          TEXT NOT NULL REFERENCES chip_families(id),
      revision             TEXT NOT NULL,
      process_node         TEXT NOT NULL,
      target_wafer_starts  INT NOT NULL,
      status               TEXT NOT NULL DEFAULT 'ACTIVE',
      submitted_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at         TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS idx_revisions_family ON design_revisions(chip_family);
    CREATE INDEX IF NOT EXISTS idx_tapeouts_status  ON tapeouts(status);
    CREATE INDEX IF NOT EXISTS idx_tapeouts_family  ON tapeouts(chip_family);

    INSERT INTO chip_families (id, name, process_node, latest_revision, status, teops_target)
    VALUES
      ('cf-ai5', 'AI5', '3nm', 'r4', 'ACTIVE', 362),
      ('cf-ai6', 'AI6', '2nm', 'r1', 'ACTIVE', 1000)
    ON CONFLICT (id) DO NOTHING;
  `);
  console.log("[l2] DB schema ready");
}

// ── Kafka ──────────────────────────────────────────────────────────────────

let producer: Producer;

async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l2-design",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to yield measurements from L3 for DFM feedback loop
  const consumer = kafka.consumer({ groupId: "l2-design" });
  await consumer.connect();
  await consumer.subscribe({
    topic: TOPICS.L3.YIELD_MEASUREMENT,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const yieldPct: number = event.data?.yieldPercent ?? 100;
      if (yieldPct < 85) {
        console.warn(
          `[l2:kafka] DFM feedback — yield below threshold: ${yieldPct.toFixed(1)}% on lot ${event.data?.lotId}. Flagging for design review.`
        );
      }
    },
  });

  console.log("[l2:kafka] Producer ready, subscribed to L3 yield measurements");
}

async function publishTapeoutSubmitted(tapeout: {
  id: string;
  chipFamily: string;
  revision: string;
  processNode: string;
  targetWaferStarts: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L2.TAPEOUT_SUBMITTED,
    messages: [
      {
        key: tapeout.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L2",
          source: "l2-design",
          data: {
            chipFamily: tapeout.chipFamily,
            revision: tapeout.revision,
            processNode: tapeout.processNode,
            targetWaferStarts: tapeout.targetWaferStarts,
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

// GET /chip-families
app.get("/chip-families", async (_req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT * FROM chip_families ORDER BY created_at"
    );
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
  } catch (err) {
    console.error("[l2] /chip-families error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /revisions?chipFamily=
app.get("/revisions", async (req, res) => {
  try {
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
  } catch (err) {
    console.error("[l2] /revisions error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /tapeout/active
app.get("/tapeout/active", async (_req, res) => {
  try {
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
  } catch (err) {
    console.error("[l2] /tapeout/active error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /tapeout
app.post("/tapeout", async (req, res) => {
  try {
    const body = z
      .object({
        chipFamily: z.string(),
        revision: z.string(),
        targetWaferStarts: z.number().int().positive(),
      })
      .parse(req.body);

    const { rows: family } = await db.query(
      "SELECT * FROM chip_families WHERE id = $1 OR name = $1",
      [body.chipFamily]
    );
    if (!family[0])
      return res.status(404).json({ error: "Chip family not found" });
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
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    console.error("[l2] POST /tapeout error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /health
app.get("/health", async (_req, res) => {
  try {
    const { rows: active } = await db.query(
      "SELECT COUNT(*) AS cnt FROM tapeouts WHERE status = 'ACTIVE'"
    );
    const { rows: families } = await db.query(
      "SELECT COUNT(*) AS cnt FROM chip_families WHERE status = 'ACTIVE'"
    );
    const { rows: revisions } = await db.query(
      "SELECT COUNT(*) AS cnt FROM design_revisions WHERE created_at > NOW() - INTERVAL '24 hours'"
    );
    res.json({
      status: "HEALTHY",
      activeItems: parseInt(active[0].cnt),
      alerts: 0,
      throughput24h: parseInt(revisions[0].cnt),
    });
  } catch (err) {
    console.error("[l2] /health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function main() {
  await initSchema();
  await initKafka();

  app.listen(PORT, () => {
    console.log(`[tcl:l2-design] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l2-design] Fatal:", err);
  process.exit(1);
});
