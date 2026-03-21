import { Pool } from "pg";

export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l1_infrastructure",
  max: 20,
});

export async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS equipment (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      type          TEXT NOT NULL,
      zone          TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'ONLINE',
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      metadata      JSONB
    );

    CREATE TABLE IF NOT EXISTS power_zones (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      capacity_mw   FLOAT NOT NULL,
      current_mw    FLOAT NOT NULL,
      voltage_v     FLOAT NOT NULL,
      frequency_hz  FLOAT NOT NULL,
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id            TEXT PRIMARY KEY,
      equipment_id  TEXT REFERENCES equipment(id),
      severity      TEXT NOT NULL,
      code          TEXT NOT NULL,
      message       TEXT NOT NULL,
      resolved      BOOLEAN NOT NULL DEFAULT FALSE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_equipment_zone   ON equipment(zone);
    CREATE INDEX IF NOT EXISTS idx_equipment_status ON equipment(status);
    CREATE INDEX IF NOT EXISTS idx_alerts_resolved  ON alerts(resolved);

    INSERT INTO power_zones (id, name, capacity_mw, current_mw, voltage_v, frequency_hz)
    VALUES
      ('pz-1', 'Zone Alpha',   200, 180, 480, 60),
      ('pz-2', 'Zone Beta',    200, 175, 480, 60),
      ('pz-3', 'Zone Gamma',   250, 240, 480, 60),
      ('pz-4', 'Zone Delta',   200, 155, 480, 60),
      ('pz-5', 'Zone Epsilon', 150, 100, 480, 60)
    ON CONFLICT (id) DO NOTHING;
  `);
  console.log("[l1] DB schema ready");
}
