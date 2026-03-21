import { Pool } from "pg";

export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l5_testing",
  max: 20,
});

export async function initSchema(): Promise<void> {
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

    CREATE INDEX IF NOT EXISTS idx_qual_chip   ON qualifications(chip_id);
    CREATE INDEX IF NOT EXISTS idx_qual_family ON qualifications(chip_family);
    CREATE INDEX IF NOT EXISTS idx_qual_grade  ON qualifications(grade);
    CREATE INDEX IF NOT EXISTS idx_rel_chip    ON reliability_tests(chip_id);
    CREATE INDEX IF NOT EXISTS idx_rel_family  ON reliability_tests(chip_family);
  `);
  console.log("[l5] DB schema ready");
}
