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
      latest_revision   TEXT NOT NULL REFERENCES design_revisions(revision),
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

    CREATE TABLE IF NOT EXISTS pdk_versions (
      id            TEXT PRIMARY KEY,
      version       TEXT NOT NULL UNIQUE,
      process_node  TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'DRAFT',
      changelog     TEXT,
      released_at   TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS simulation_results (
      id            TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL REFERENCES chip_families(id),
      revision      TEXT NOT NULL,
      tool          TEXT NOT NULL,
      sim_type      TEXT NOT NULL,
      power_w       FLOAT,
      frequency_ghz FLOAT,
      passed        BOOLEAN NOT NULL,
      metrics       JSONB,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_revisions_family    ON design_revisions(chip_family);
    CREATE INDEX IF NOT EXISTS idx_tapeouts_status     ON tapeouts(status);
    CREATE INDEX IF NOT EXISTS idx_tapeouts_family     ON tapeouts(chip_family);
    CREATE INDEX IF NOT EXISTS idx_pdk_process_node    ON pdk_versions(process_node);
    CREATE INDEX IF NOT EXISTS idx_pdk_status          ON pdk_versions(status);
    CREATE INDEX IF NOT EXISTS idx_sim_results_family  ON simulation_results(chip_family);
    CREATE INDEX IF NOT EXISTS idx_sim_results_rev     ON simulation_results(revision);

    INSERT INTO chip_families (id, name, process_node, latest_revision, status, teops_target)
    VALUES
      ('cf-ai5', 'AI5', '3nm', 'r4', 'ACTIVE', 362),
      ('cf-ai6', 'AI6', '2nm', 'r1', 'ACTIVE', 1000)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO pdk_versions (id, version, process_node, status, changelog, released_at)
    VALUES
      ('pdk-3nm-v1', '3nm-v1.4.2', '3nm', 'RELEASED', 'AI5 production PDK — BEOL metal stack optimized for 362 TOps target', NOW()),
      ('pdk-2nm-v1', '2nm-v0.9.1', '2nm', 'DRAFT',    'AI6 pre-release PDK — initial FEOL design rules', NULL)
    ON CONFLICT (id) DO NOTHING;
  `);
  console.log("[l2] DB schema ready");
}
