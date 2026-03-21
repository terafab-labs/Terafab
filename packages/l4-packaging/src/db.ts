import { Pool } from "pg";

export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l4_packaging",
  max: 20,
});

export async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS package_lots (
      id              TEXT PRIMARY KEY,
      wafer_lot_id    TEXT NOT NULL,
      chip_family     TEXT NOT NULL,
      package_type    TEXT NOT NULL,
      die_count       INT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'QUEUED',
      started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at    TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS thermal_checks (
      id              TEXT PRIMARY KEY,
      package_lot_id  TEXT NOT NULL REFERENCES package_lots(id),
      max_temp_c      FLOAT NOT NULL,
      ambient_temp_c  FLOAT NOT NULL,
      theta_ja        FLOAT NOT NULL,
      pass            BOOLEAN NOT NULL,
      checked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_pkg_lots_status ON package_lots(status);
    CREATE INDEX IF NOT EXISTS idx_pkg_lots_wafer  ON package_lots(wafer_lot_id);
    CREATE INDEX IF NOT EXISTS idx_thermal_pkg     ON thermal_checks(package_lot_id);
  `);
  console.log("[l4] DB schema ready");
}
