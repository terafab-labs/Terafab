import { z } from "zod";

/** Base envelope wrapping every event on the bus */
export const BaseEventSchema = z.object({
  eventId: z.string().uuid(),
  timestamp: z.string().datetime(),
  layer: z.enum(["L1", "L2", "L3", "L4", "L5", "L6"]),
  source: z.string(), // service that emitted this event
  correlationId: z.string().uuid().optional(), // trace across layers
});

// ─── Layer 1: Infrastructure ───────────────────────────────────────────────

export const PowerReadingEvent = BaseEventSchema.extend({
  layer: z.literal("L1"),
  data: z.object({
    zone: z.string(),
    megawatts: z.number(),
    voltageV: z.number(),
    frequencyHz: z.number(),
  }),
});

export const EquipmentAlertEvent = BaseEventSchema.extend({
  layer: z.literal("L1"),
  data: z.object({
    equipmentId: z.string(),
    severity: z.enum(["info", "warning", "critical"]),
    code: z.string(),
    message: z.string(),
  }),
});

// ─── Layer 2: Design ───────────────────────────────────────────────────────

export const DesignRevisionEvent = BaseEventSchema.extend({
  layer: z.literal("L2"),
  data: z.object({
    chipFamily: z.string(), // e.g. "AI5", "AI6"
    revision: z.string(),
    author: z.string(),
    changeType: z.enum(["logic", "memory", "interconnect", "packaging", "full"]),
    dfmScore: z.number().min(0).max(100).optional(),
  }),
});

export const TapeoutSubmittedEvent = BaseEventSchema.extend({
  layer: z.literal("L2"),
  data: z.object({
    chipFamily: z.string(),
    revision: z.string(),
    processNode: z.string(), // e.g. "2nm"
    targetWaferStarts: z.number(),
  }),
});

// ─── Layer 3: Fabrication ──────────────────────────────────────────────────

export const WaferLotEvent = BaseEventSchema.extend({
  layer: z.literal("L3"),
  data: z.object({
    lotId: z.string(),
    chipFamily: z.string(),
    revision: z.string(),
    waferCount: z.number(),
    processNode: z.string(),
    chamberId: z.string(),
  }),
});

export const YieldMeasurementEvent = BaseEventSchema.extend({
  layer: z.literal("L3"),
  data: z.object({
    lotId: z.string(),
    waferIndex: z.number(),
    yieldPercent: z.number().min(0).max(100),
    diePerWafer: z.number(),
    goodDie: z.number(),
    defectMap: z.record(z.string(), z.number()).optional(),
  }),
});

export const SpcViolationEvent = BaseEventSchema.extend({
  layer: z.literal("L3"),
  data: z.object({
    lotId: z.string(),
    processStep: z.string(),
    parameter: z.string(),
    value: z.number(),
    ucl: z.number(),
    lcl: z.number(),
    rule: z.string(), // e.g. "Western Electric Rule 1"
  }),
});

// ─── Layer 4: Packaging ────────────────────────────────────────────────────

export const PackageLotEvent = BaseEventSchema.extend({
  layer: z.literal("L4"),
  data: z.object({
    packageLotId: z.string(),
    waferLotId: z.string(),
    packageType: z.enum(["2.5D", "3D-stack", "chiplet", "monolithic"]),
    dieCount: z.number(),
  }),
});

export const ThermalCheckEvent = BaseEventSchema.extend({
  layer: z.literal("L4"),
  data: z.object({
    packageLotId: z.string(),
    maxTempC: z.number(),
    ambientTempC: z.number(),
    thetaJA: z.number(), // thermal resistance junction-to-ambient
    pass: z.boolean(),
  }),
});

// ─── Layer 5: Testing ──────────────────────────────────────────────────────

export const ChipQualificationEvent = BaseEventSchema.extend({
  layer: z.literal("L5"),
  data: z.object({
    chipId: z.string(),
    packageLotId: z.string(),
    chipFamily: z.string(),
    grade: z.enum(["automotive", "industrial", "commercial"]),
    teopsScore: z.number(), // tera-operations per second measured
    powerW: z.number(),
    qualified: z.boolean(),
    rejectionReason: z.string().optional(),
  }),
});

export const ReliabilityResultEvent = BaseEventSchema.extend({
  layer: z.literal("L5"),
  data: z.object({
    chipId: z.string(),
    test: z.enum(["HTOL", "ELFR", "TC", "HAST", "ESD"]),
    durationHours: z.number(),
    tempRangeCMin: z.number(),
    tempRangeCMax: z.number(),
    pass: z.boolean(),
  }),
});

// ─── Layer 6: Product Ecosystem ────────────────────────────────────────────

export const ChipShippedEvent = BaseEventSchema.extend({
  layer: z.literal("L6"),
  data: z.object({
    shipmentId: z.string(),
    chipFamily: z.string(),
    quantity: z.number(),
    destination: z.enum(["vehicle", "optimus", "dojo", "robotaxi", "xai"]),
    hwVersion: z.string(), // e.g. "HW5"
  }),
});

export const FleetTelemetryEvent = BaseEventSchema.extend({
  layer: z.literal("L6"),
  data: z.object({
    vehicleId: z.string(),
    chipId: z.string(),
    chipFamily: z.string(),
    inferenceLatencyMs: z.number(),
    powerW: z.number(),
    thermalThrottling: z.boolean(),
    fsdVersion: z.string(),
    uptimeHours: z.number(),
  }),
});

// ─── Type exports ──────────────────────────────────────────────────────────

export type PowerReading = z.infer<typeof PowerReadingEvent>;
export type EquipmentAlert = z.infer<typeof EquipmentAlertEvent>;
export type DesignRevision = z.infer<typeof DesignRevisionEvent>;
export type TapeoutSubmitted = z.infer<typeof TapeoutSubmittedEvent>;
export type WaferLot = z.infer<typeof WaferLotEvent>;
export type YieldMeasurement = z.infer<typeof YieldMeasurementEvent>;
export type SpcViolation = z.infer<typeof SpcViolationEvent>;
export type PackageLot = z.infer<typeof PackageLotEvent>;
export type ThermalCheck = z.infer<typeof ThermalCheckEvent>;
export type ChipQualification = z.infer<typeof ChipQualificationEvent>;
export type ReliabilityResult = z.infer<typeof ReliabilityResultEvent>;
export type ChipShipped = z.infer<typeof ChipShippedEvent>;
export type FleetTelemetry = z.infer<typeof FleetTelemetryEvent>;
