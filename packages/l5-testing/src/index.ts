import express from "express";
import cors from "cors";
import { Pool } from "pg";
import { Kafka, Producer } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { TOPICS } from "@tcl/shared";

const PORT = parseInt(process.env.PORT ?? "4005", 10);

// ── Database ───────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l5_testing",
  max: 20,
});

async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS qualifications (
      id                TEXT PRIMARY KEY,
      chip_id           TEXT NOT NULL,
      package_lot_id    TEXT NOT NULL,
      chip_family       TEXT NOT NULL,
      grade             TEXT NOT NULL,
      teops_score       FLOAT NOT NULL,
      power_w           FLOAT NOT NULL,
      qualified         BOOLEAN NOT NULL,
      rejection_reason  TEXT,
      tested_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS reliability_tests (
      id              TEXT PRIMARY KEY,
      chip_id         TEXT NOT NULL,
      chip_family     TEXT NOT NULL,
      test_type       TEXT NOT NULL,
      duration_hours  FLOAT NOT NULL,
      temp_min_c      FLOAT NOT NULL,
      temp_max_c      FLOAT NOT NULL,
      pass            BOOLEAN NOT NULL,
      run_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_qual_chip       ON qualifications(chip_id);
    CREATE INDEX IF NOT EXISTS idx_qual_family     ON qualifications(chip_family);
    CREATE INDEX IF NOT EXISTS idx_qual_grade      ON qualifications(grade);
    CREATE INDEX IF NOT EXISTS idx_rel_chip        ON reliability_tests(chip_id);
    CREATE INDEX IF NOT EXISTS idx_rel_family      ON reliability_tests(chip_family);
  `);
  console.log("[l5] DB schema ready");
}

// ── Kafka ──────────────────────────────────────────────────────────────────

let producer: Producer;

async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l5-testing",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L4 package lot completions to auto-queue testing
  const consumer = kafka.consumer({ groupId: "l5-testing" });
  await consumer.connect();
  await consumer.subscribe({
    topic: TOPICS.L4.PACKAGE_LOT_COMPLETED,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { packageLotId, dieCount } = event.data ?? {};
      console.log(
        `[l5:kafka] Package lot completed — ${packageLotId} (${dieCount} die), auto-queuing testing`
      );
    },
  });

  console.log("[l5:kafka] Producer ready, subscribed to L4 package lot completions");
}

async function publishChipQualified(chip: {
  chipId: string;
  packageLotId: string;
  chipFamily: string;
  grade: string;
  teopsScore: number;
  powerW: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L5.CHIP_QUALIFIED,
    messages: [
      {
        key: chip.chipId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L5",
          source: "l5-testing",
          data: { ...chip, qualified: true },
        }),
      },
    ],
  });
}

async function publishChipRejected(chip: {
  chipId: string;
  packageLotId: string;
  chipFamily: string;
  grade: string;
  teopsScore: number;
  powerW: number;
  rejectionReason: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L5.CHIP_REJECTED,
    messages: [
      {
        key: chip.chipId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L5",
          source: "l5-testing",
          data: { ...chip, qualified: false },
        }),
      },
    ],
  });
}

// ── Routes ─────────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json());

// GET /qualifications
app.get("/qualifications", async (req, res) => {
  try {
    const { chipFamily, grade } = req.query;
    let query = "SELECT * FROM qualifications WHERE 1=1";
    const params: unknown[] = [];
    if (chipFamily) {
      params.push(chipFamily);
      query += ` AND chip_family = $${params.length}`;
    }
    if (grade) {
      params.push(grade);
      query += ` AND grade = $${params.length}`;
    }
    query += " ORDER BY tested_at DESC LIMIT 100";
    const { rows } = await db.query(query, params);
    res.json(rows.map(rowToQual));
  } catch (err) {
    console.error("[l5] GET /qualifications error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /qualifications/:chipId
app.get("/qualifications/:chipId", async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT * FROM qualifications WHERE chip_id = $1 ORDER BY tested_at DESC LIMIT 1",
      [req.params.chipId]
    );
    if (!rows[0]) return res.status(404).json({ error: "Qualification not found" });
    res.json(rowToQual(rows[0]));
  } catch (err) {
    console.error("[l5] GET /qualifications/:chipId error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /qualifications
app.post("/qualifications", async (req, res) => {
  try {
    const body = z
      .object({
        chipId: z.string(),
        packageLotId: z.string(),
        chipFamily: z.string(),
        grade: z.enum(["automotive", "industrial", "commercial"]),
        teopsScore: z.number(),
        powerW: z.number(),
        qualified: z.boolean(),
        rejectionReason: z.string().optional(),
      })
      .parse(req.body);

    const id = uuidv4();
    await db.query(
      `INSERT INTO qualifications
         (id, chip_id, package_lot_id, chip_family, grade, teops_score, power_w, qualified, rejection_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        body.chipId,
        body.packageLotId,
        body.chipFamily,
        body.grade,
        body.teopsScore,
        body.powerW,
        body.qualified,
        body.rejectionReason ?? null,
      ]
    );

    if (body.qualified) {
      await publishChipQualified(body);
    } else {
      await publishChipRejected({
        ...body,
        rejectionReason: body.rejectionReason ?? "FAILED_ATE",
      });
    }

    const { rows } = await db.query(
      "SELECT * FROM qualifications WHERE id = $1",
      [id]
    );
    res.status(201).json(rowToQual(rows[0]));
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    console.error("[l5] POST /qualifications error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /reliability/stats?chipFamily=
app.get("/reliability/stats", async (req, res) => {
  try {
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
        passRatePct:
          parseInt(r.total) > 0
            ? Math.round((parseInt(r.passed) / parseInt(r.total)) * 100)
            : 0,
        avgTeops: parseFloat(r.avg_teops ?? "0"),
        avgPowerW: parseFloat(r.avg_power_w ?? "0"),
      }))
    );
  } catch (err) {
    console.error("[l5] GET /reliability/stats error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /health
app.get("/health", async (_req, res) => {
  try {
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
  } catch (err) {
    console.error("[l5] /health error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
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

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function main() {
  await initSchema();
  await initKafka();

  app.listen(PORT, () => {
    console.log(`[tcl:l5-testing] Listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error("[tcl:l5-testing] Fatal:", err);
  process.exit(1);
});
