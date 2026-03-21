/**
 * Kafka topic registry — one cluster of topics per Terafab layer.
 * All inter-layer communication flows through these topics.
 *
 * Naming convention: terafab.<layer>.<domain>.<event>
 */
export const TOPICS = {
  // Layer 1 — Foundation & Infrastructure
  L1: {
    POWER_READING: "terafab.l1.power.reading",
    CLEANROOM_TELEMETRY: "terafab.l1.cleanroom.telemetry",
    EQUIPMENT_ALERT: "terafab.l1.equipment.alert",
    EQUIPMENT_STATUS: "terafab.l1.equipment.status",
    WATER_QUALITY: "terafab.l1.water.quality",
  },

  // Layer 2 — Design & Architecture
  L2: {
    DESIGN_REVISION: "terafab.l2.design.revision",
    PDK_UPDATED: "terafab.l2.pdk.updated",
    DFM_FEEDBACK: "terafab.l2.dfm.feedback",
    TAPEOUT_SUBMITTED: "terafab.l2.tapeout.submitted",
    SIMULATION_RESULT: "terafab.l2.simulation.result",
  },

  // Layer 3 — Core Fabrication
  L3: {
    WAFER_LOT_STARTED: "terafab.l3.wafer.lot-started",
    WAFER_LOT_COMPLETED: "terafab.l3.wafer.lot-completed",
    PROCESS_STEP_DONE: "terafab.l3.process.step-done",
    YIELD_MEASUREMENT: "terafab.l3.yield.measurement",
    SPC_VIOLATION: "terafab.l3.spc.violation",
    RECIPE_CHANGED: "terafab.l3.recipe.changed",
  },

  // Layer 4 — Advanced Packaging & Integration
  L4: {
    PACKAGE_LOT_STARTED: "terafab.l4.package.lot-started",
    PACKAGE_LOT_COMPLETED: "terafab.l4.package.lot-completed",
    STACK_BONDED: "terafab.l4.stack.bonded",
    INTERPOSER_READY: "terafab.l4.interposer.ready",
    THERMAL_CHECK: "terafab.l4.thermal.check",
  },

  // Layer 5 — Testing, Validation & Qualification
  L5: {
    TEST_RUN_STARTED: "terafab.l5.test.run-started",
    TEST_RUN_COMPLETED: "terafab.l5.test.run-completed",
    CHIP_QUALIFIED: "terafab.l5.chip.qualified",
    CHIP_REJECTED: "terafab.l5.chip.rejected",
    RELIABILITY_RESULT: "terafab.l5.reliability.result",
    ATE_MEASUREMENT: "terafab.l5.ate.measurement",
  },

  // Layer 6 — Product Ecosystem & Scaling
  L6: {
    CHIP_SHIPPED: "terafab.l6.chip.shipped",
    FLEET_TELEMETRY: "terafab.l6.fleet.telemetry",
    PERFORMANCE_REPORT: "terafab.l6.performance.report",
    OTA_DEPLOYED: "terafab.l6.ota.deployed",
    SUPPLY_FORECAST: "terafab.l6.supply.forecast",
  },
} as const;

export type TopicKey = (typeof TOPICS)[keyof typeof TOPICS][keyof (typeof TOPICS)[keyof typeof TOPICS]];
