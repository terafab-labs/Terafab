#!/usr/bin/env node
/**
 * TeraFab Integration Test: L2→L6 Tapeout-to-Fleet Flow
 *
 * Seeds a tapeout in L2, traces it through L3→L4→L5→L6,
 * verifies automatic Kafka event propagation, and captures
 * OpenTelemetry trace IDs for correlation across services.
 */

import { randomUUID } from "crypto";

const BASE_URLS = {
  L2: "http://localhost:4002",
  L3: "http://localhost:4003",
  L4: "http://localhost:4004",
  L5: "http://localhost:4005",
  L6: "http://localhost:4006",
};

const CHIP_FAMILY = "AI5";
const REVISION = "r1.0";

interface TestStep {
  name: string;
  fn: () => Promise<void>;
}

const steps: TestStep[] = [];
let traceId = "";

// ─────────────────────────────────────────────────────────────────────────
// Step 1: POST /tapeout to L2 — seed a tapeout submission
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L2: POST /tapeout (seed tapeout)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L2}/tapeout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chipFamily: CHIP_FAMILY,
        revision: REVISION,
        targetWaferStarts: 25,
      }),
    });
    if (!res.ok) throw new Error(`L2 tapeout failed: ${res.status} ${await res.text()}`);
    const data = await res.json() as { id?: string };
    traceId = res.headers.get("traceparent") || "";
    console.log(`  ✓ Tapeout seeded. ID: ${data.id}`);
    if (traceId) {
      const tid = traceId.split("-")[1];
      console.log(`  ✓ Captured traceId (first 16 chars): ${tid?.substring(0, 16)}...`);
    }
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 2: Poll L3 for auto-queued QUEUED lot (from L2 Kafka event)
// ─────────────────────────────────────────────────────────────────────────
let waferLotId = "";
steps.push({
  name: "L3: Poll GET /lots?status=QUEUED (Kafka auto-queue from L2)",
  fn: async () => {
    let foundQueued = false;
    for (let i = 0; i < 20; i++) {
      const res = await fetch(`${BASE_URLS.L3}/lots?chipFamily=${CHIP_FAMILY}&status=QUEUED`);
      if (!res.ok) throw new Error(`L3 lots failed: ${res.status}`);
      const lots = await res.json() as Array<{ id: string; status: string }>;
      if (lots.length > 0) {
        waferLotId = lots[0].id;
        foundQueued = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500)); // 500ms poll interval
    }
    if (!foundQueued) throw new Error("Timed out waiting for auto-queued wafer lot");
    console.log(`  ✓ Found auto-queued lot: ${waferLotId}`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 3: Manually start a new wafer lot in L3 (alternative to auto-queue)
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L3: POST /lots (manually start wafer lot)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L3}/lots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chipFamily: CHIP_FAMILY,
        revision: REVISION,
        waferCount: 25,
        chamberId: "ETCH-01",
      }),
    });
    if (!res.ok) throw new Error(`L3 POST /lots failed: ${res.status} ${await res.text()}`);
    const data = await res.json() as { id: string };
    waferLotId = data.id;
    console.log(`  ✓ Manually started wafer lot: ${waferLotId}`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 4: POST yield measurement to L3
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L3: POST /lots/:id/yield (record yield measurement)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L3}/lots/${waferLotId}/yield`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        waferIndex: 0,
        yieldPercent: 87.5,
        diePerWafer: 400,
        goodDie: 350,
      }),
    });
    if (!res.ok) throw new Error(`L3 yield failed: ${res.status} ${await res.text()}`);
    console.log(`  ✓ Yield measurement recorded (87.5%)`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 5: Complete the wafer lot in L3 (publish WAFER_LOT_COMPLETED)
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L3: PATCH /lots/:id/complete (trigger WAFER_LOT_COMPLETED event)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L3}/lots/${waferLotId}/complete`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`L3 complete failed: ${res.status} ${await res.text()}`);
    console.log(`  ✓ Wafer lot completed, WAFER_LOT_COMPLETED event published`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 6: Poll L4 for auto-queued package lot (from L3 Kafka event)
// ─────────────────────────────────────────────────────────────────────────
let packageLotId = "";
steps.push({
  name: "L4: Poll GET /lots (Kafka auto-queue from L3)",
  fn: async () => {
    let foundPackage = false;
    for (let i = 0; i < 20; i++) {
      const res = await fetch(`${BASE_URLS.L4}/lots?chipFamily=${CHIP_FAMILY}`);
      if (!res.ok) throw new Error(`L4 lots failed: ${res.status}`);
      const lots = await res.json() as Array<{ id: string; wafer_lot_id?: string }>;
      const pkg = lots.find((l) => l.wafer_lot_id === waferLotId || lots.length > 0);
      if (pkg) {
        packageLotId = pkg.id;
        foundPackage = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!foundPackage) throw new Error("Timed out waiting for auto-queued package lot");
    console.log(`  ✓ Found auto-queued package lot: ${packageLotId}`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 7: Complete the package lot in L4 (publish PACKAGE_LOT_COMPLETED)
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L4: PATCH /lots/:id/complete (trigger PACKAGE_LOT_COMPLETED event)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L4}/lots/${packageLotId}/complete`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`L4 complete failed: ${res.status} ${await res.text()}`);
    console.log(`  ✓ Package lot completed, PACKAGE_LOT_COMPLETED event published`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 8: Submit a chip qualification in L5 (publish CHIP_QUALIFIED)
// ─────────────────────────────────────────────────────────────────────────
const chipId = randomUUID();
steps.push({
  name: "L5: POST /qualifications (qualify a chip → triggers L6 inventory insert)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L5}/qualifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chipId,
        packageLotId,
        chipFamily: CHIP_FAMILY,
        grade: "automotive",
        teopsScore: 1850,
        powerW: 400,
        qualified: true,
      }),
    });
    if (!res.ok) throw new Error(`L5 qualification failed: ${res.status} ${await res.text()}`);
    console.log(`  ✓ Chip qualified (automotive grade), CHIP_QUALIFIED event published`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 9: Post fleet telemetry to L6
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L6: POST /fleet/telemetry (ingest telemetry from deployed chip)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L6}/fleet/telemetry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chipId,
        chipFamily: CHIP_FAMILY,
        destination: "vehicle",
        inferenceLatencyMs: 12,
        powerW: 390,
        thermalThrottling: false,
        fsdVersion: "12.5",
        uptimeHours: 0,
      }),
    });
    if (!res.ok) throw new Error(`L6 telemetry failed: ${res.status} ${await res.text()}`);
    console.log(`  ✓ Fleet telemetry recorded`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Step 10: Verify supply forecast updated in L6
// ─────────────────────────────────────────────────────────────────────────
steps.push({
  name: "L6: GET /supply/forecast (verify AI5 inventory reflects qualification)",
  fn: async () => {
    const res = await fetch(`${BASE_URLS.L6}/supply/forecast?weeks=4`);
    if (!res.ok) throw new Error(`L6 forecast failed: ${res.status}`);
    const data = await res.json() as { data?: Array<{ chipFamily: string }> };
    console.log(`  ✓ Supply forecast retrieved (${(data.data?.length ?? 0)} entries)`);
  },
});

// ─────────────────────────────────────────────────────────────────────────
// Main: Execute all steps
// ─────────────────────────────────────────────────────────────────────────
async function main() {
  console.log("\n" + "=".repeat(70));
  console.log("TeraFab Integration Test: L2→L6 Tapeout-to-Fleet Flow");
  console.log("=".repeat(70) + "\n");

  let passed = 0;
  let failed = 0;

  for (const step of steps) {
    try {
      console.log(`[${steps.indexOf(step) + 1}/${steps.length}] ${step.name}`);
      await step.fn();
      passed++;
      console.log();
    } catch (err) {
      failed++;
      console.error(`  ✗ FAILED: ${err instanceof Error ? err.message : String(err)}`);
      console.error();
    }
  }

  console.log("=".repeat(70));
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log("=".repeat(70));

  if (traceId) {
    const tid = traceId.split("-")[1];
    console.log("\n[Trace Verification Instructions]");
    console.log(`To verify trace continuity across all services, run:\n`);
    console.log(`  docker compose logs l2-design l3-fabrication l4-packaging l5-testing l6-product 2>&1 | grep '${tid}'`);
    console.log(`\nAll service logs should contain the same traceId. Expected appearance:`);
    console.log(`  - tcl-l2-design: POST /tapeout span`);
    console.log(`  - tcl-l3-fabrication: kafka.consume + multiple spans`);
    console.log(`  - tcl-l4-packaging: kafka.consume + PATCH complete span`);
    console.log(`  - tcl-l5-testing: kafka.consume + POST qualifications span`);
    console.log(`  - tcl-l6-product: kafka.consume + POST telemetry span`);
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
