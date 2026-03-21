import { Pool } from "pg";

export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://tcl:tcl@localhost:5433/l6_product",
  max: 20,
});

export async function initSchema(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS shipments (
      id            TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL,
      quantity      INT NOT NULL,
      destination   TEXT NOT NULL,
      hw_version    TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'PENDING',
      shipped_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      delivered_at  TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS qualified_inventory (
      chip_id       TEXT PRIMARY KEY,
      chip_family   TEXT NOT NULL,
      grade         TEXT NOT NULL,
      teops_score   FLOAT NOT NULL,
      power_w       FLOAT NOT NULL,
      received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      shipped       BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS fleet_telemetry (
      id                    TEXT PRIMARY KEY,
      chip_id               TEXT NOT NULL,
      chip_family           TEXT NOT NULL,
      destination           TEXT NOT NULL,
      inference_latency_ms  FLOAT NOT NULL,
      power_w               FLOAT NOT NULL,
      thermal_throttling    BOOLEAN NOT NULL,
      fsd_version           TEXT NOT NULL,
      uptime_hours          FLOAT NOT NULL,
      recorded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_shipments_dest   ON shipments(destination);
    CREATE INDEX IF NOT EXISTS idx_shipments_status ON shipments(status);
    CREATE INDEX IF NOT EXISTS idx_inventory_family ON qualified_inventory(chip_family);
    CREATE INDEX IF NOT EXISTS idx_telemetry_chip   ON fleet_telemetry(chip_id);
    CREATE INDEX IF NOT EXISTS idx_telemetry_dest   ON fleet_telemetry(destination);
  `);
  console.log("[l6] DB schema ready");
}
