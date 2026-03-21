import { Pool } from "pg";

export const db = new Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l3_fabrication",
  max: 20,
});

export async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS wafer_lots (
      id            TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL,
      revision      TEXT NOT NULL,
      wafer_count   INT  NOT NULL,
      process_node  TEXT NOT NULL,
      chamber_id    TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'QUEUED',
      started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at  TIMESTAMPTZ,
      recipe_id     TEXT
    );

    CREATE TABLE IF NOT EXISTS yield_measurements (
      id              TEXT PRIMARY KEY,
      lot_id          TEXT NOT NULL REFERENCES wafer_lots(id),
      wafer_index     INT  NOT NULL,
      yield_percent   FLOAT NOT NULL,
      die_per_wafer   INT NOT NULL,
      good_die        INT NOT NULL,
      timestamp       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS spc_violations (
      id            TEXT PRIMARY KEY,
      lot_id        TEXT NOT NULL REFERENCES wafer_lots(id),
      process_step  TEXT NOT NULL,
      parameter     TEXT NOT NULL,
      value         FLOAT NOT NULL,
      ucl           FLOAT NOT NULL,
      lcl           FLOAT NOT NULL,
      rule          TEXT NOT NULL,
      timestamp     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_lots_status       ON wafer_lots(status);
    CREATE INDEX IF NOT EXISTS idx_lots_chip_family  ON wafer_lots(chip_family);
    CREATE INDEX IF NOT EXISTS idx_yield_lot         ON yield_measurements(lot_id);
    CREATE INDEX IF NOT EXISTS idx_spc_lot           ON spc_violations(lot_id);
  `);
  console.log("[l3] DB schema ready");
}
