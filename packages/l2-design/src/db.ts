import { Pool } from "pg";

export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l2_design",
  max: 20,
});

export async function initSchema(): Promise<void> {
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
