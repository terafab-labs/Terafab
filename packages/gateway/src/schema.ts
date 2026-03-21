import { gql } from "graphql-tag";

/**
 * TCL Gateway schema — federated supergraph stitching all 6 layer subgraphs.
 * Each layer service exposes its own subgraph; the gateway merges them here.
 *
 * Subgraph endpoints (configured via env):
 *   L1_URL, L2_URL, L3_URL, L4_URL, L5_URL, L6_URL
 */
export const typeDefs = gql`
  type Query {
    # Infrastructure
    infrastructureStatus: InfrastructureStatus!
    powerZones: [PowerZone!]!
    equipment(id: ID!): Equipment

    # Design
    chipFamilies: [ChipFamily!]!
    designRevisions(chipFamily: String!): [DesignRevision!]!
    activeTapeout: Tapeout

    # Fabrication
    waferLots(status: LotStatus): [WaferLot!]!
    waferLot(id: ID!): WaferLot
    yieldSummary(chipFamily: String!, days: Int!): YieldSummary!

    # Packaging
    packageLots(status: LotStatus): [PackageLot!]!
    packageLot(id: ID!): PackageLot

    # Testing
    chipQualifications(chipFamily: String, grade: ChipGrade): [ChipQualification!]!
    reliabilityStats(chipFamily: String!): ReliabilityStats!

    # Product
    shipments(destination: Destination): [Shipment!]!
    fleetHealth(destination: Destination!): FleetHealth!
    supplyForecast(weeks: Int!): [SupplyForecastWeek!]!

    # Cross-layer
    chipLifecycle(chipId: ID!): ChipLifecycle!
    layerHealthSummary: LayerHealthSummary!
  }

  type Mutation {
    # Design → Fab handoff
    submitTapeout(input: TapeoutInput!): Tapeout!

    # Fab control
    startWaferLot(input: WaferLotInput!): WaferLot!
    updateRecipe(lotId: ID!, recipeId: String!): WaferLot!

    # Testing
    submitTestResult(input: TestResultInput!): ChipQualification!

    # Shipping
    createShipment(input: ShipmentInput!): Shipment!
  }

  type Subscription {
    # Real-time streams from every layer
    equipmentAlerts(severity: AlertSeverity): EquipmentAlert!
    yieldUpdates(chipFamily: String): YieldMeasurement!
    spcViolations: SpcViolation!
    chipQualified(grade: ChipGrade): ChipQualification!
    fleetTelemetry(destination: Destination): FleetTelemetryPoint!
  }

  # ─── Layer 1 types ────────────────────────────────────────────────────────

  type InfrastructureStatus {
    cleanroomCount: Int!
    totalPowerMW: Float!
    criticalAlerts: Int!
    updatedAt: String!
  }

  type PowerZone {
    id: ID!
    name: String!
    megawatts: Float!
    voltageV: Float!
    frequencyHz: Float!
    timestamp: String!
  }

  type Equipment {
    id: ID!
    name: String!
    type: String!
    status: EquipmentStatus!
    lastMaintenanceAt: String
    alerts: [EquipmentAlert!]!
  }

  type EquipmentAlert {
    id: ID!
    equipmentId: ID!
    severity: AlertSeverity!
    code: String!
    message: String!
    timestamp: String!
  }

  enum EquipmentStatus { ONLINE OFFLINE MAINTENANCE DEGRADED }
  enum AlertSeverity { INFO WARNING CRITICAL }

  # ─── Layer 2 types ────────────────────────────────────────────────────────

  type ChipFamily {
    id: ID!
    name: String!       # AI5, AI6, …
    processNode: String!
    latestRevision: String!
    status: DesignStatus!
    teopsTarget: Float!
  }

  type DesignRevision {
    id: ID!
    chipFamily: String!
    revision: String!
    author: String!
    changeType: ChangeType!
    dfmScore: Float
    createdAt: String!
  }

  type Tapeout {
    id: ID!
    chipFamily: String!
    revision: String!
    processNode: String!
    targetWaferStarts: Int!
    submittedAt: String!
    status: TapeoutStatus!
  }

  enum DesignStatus { RESEARCH DESIGN TAPEOUT_READY IN_PRODUCTION }
  enum ChangeType { LOGIC MEMORY INTERCONNECT PACKAGING FULL }
  enum TapeoutStatus { PENDING ACCEPTED IN_PROGRESS COMPLETED }

  # ─── Layer 3 types ────────────────────────────────────────────────────────

  type WaferLot {
    id: ID!
    chipFamily: String!
    revision: String!
    waferCount: Int!
    processNode: String!
    chamberId: String!
    status: LotStatus!
    startedAt: String!
    completedAt: String
    yieldMeasurements: [YieldMeasurement!]!
  }

  type YieldMeasurement {
    id: ID!
    lotId: ID!
    waferIndex: Int!
    yieldPercent: Float!
    diePerWafer: Int!
    goodDie: Int!
    timestamp: String!
  }

  type YieldSummary {
    chipFamily: String!
    periodDays: Int!
    avgYieldPercent: Float!
    totalGoodDie: Int!
    totalWafers: Int!
    trendDirection: TrendDirection!
  }

  type SpcViolation {
    id: ID!
    lotId: ID!
    processStep: String!
    parameter: String!
    value: Float!
    ucl: Float!
    lcl: Float!
    rule: String!
    timestamp: String!
  }

  enum LotStatus { QUEUED IN_PROGRESS COMPLETED SCRAPPED }
  enum TrendDirection { UP DOWN FLAT }

  # ─── Layer 4 types ────────────────────────────────────────────────────────

  type PackageLot {
    id: ID!
    waferLotId: ID!
    packageType: PackageType!
    dieCount: Int!
    status: LotStatus!
    startedAt: String!
    completedAt: String
    thermalChecks: [ThermalCheck!]!
  }

  type ThermalCheck {
    id: ID!
    packageLotId: ID!
    maxTempC: Float!
    ambientTempC: Float!
    thetaJA: Float!
    pass: Boolean!
    timestamp: String!
  }

  enum PackageType { TWO_POINT_FIVE_D THREE_D_STACK CHIPLET MONOLITHIC }

  # ─── Layer 5 types ────────────────────────────────────────────────────────

  type ChipQualification {
    id: ID!
    chipId: ID!
    packageLotId: ID!
    chipFamily: String!
    grade: ChipGrade!
    teopsScore: Float!
    powerW: Float!
    qualified: Boolean!
    rejectionReason: String
    qualifiedAt: String!
  }

  type ReliabilityStats {
    chipFamily: String!
    totalTested: Int!
    passRate: Float!
    byTest: [ReliabilityTestStat!]!
  }

  type ReliabilityTestStat {
    test: ReliabilityTest!
    passRate: Float!
    count: Int!
  }

  enum ChipGrade { AUTOMOTIVE INDUSTRIAL COMMERCIAL }
  enum ReliabilityTest { HTOL ELFR TC HAST ESD }

  # ─── Layer 6 types ────────────────────────────────────────────────────────

  type Shipment {
    id: ID!
    chipFamily: String!
    quantity: Int!
    destination: Destination!
    hwVersion: String!
    shippedAt: String!
  }

  type FleetHealth {
    destination: Destination!
    activeUnits: Int!
    avgInferenceLatencyMs: Float!
    avgPowerW: Float!
    thermalThrottlingPercent: Float!
    updatedAt: String!
  }

  type FleetTelemetryPoint {
    vehicleId: ID!
    chipId: ID!
    chipFamily: String!
    inferenceLatencyMs: Float!
    powerW: Float!
    thermalThrottling: Boolean!
    timestamp: String!
  }

  type SupplyForecastWeek {
    weekStarting: String!
    projectedOutput: Int!
    chipFamily: String!
    destination: Destination!
  }

  enum Destination { VEHICLE OPTIMUS DOJO ROBOTAXI XAI }

  # ─── Cross-layer types ────────────────────────────────────────────────────

  type ChipLifecycle {
    chipId: ID!
    chipFamily: String!
    waferLot: WaferLot
    packageLot: PackageLot
    qualification: ChipQualification
    shipment: Shipment
    fleetTelemetry: [FleetTelemetryPoint!]!
  }

  type LayerHealthSummary {
    l1: LayerHealth!
    l2: LayerHealth!
    l3: LayerHealth!
    l4: LayerHealth!
    l5: LayerHealth!
    l6: LayerHealth!
    updatedAt: String!
  }

  type LayerHealth {
    layer: String!
    status: LayerStatus!
    activeItems: Int!
    alerts: Int!
    throughput24h: Float!
  }

  enum LayerStatus { HEALTHY DEGRADED DOWN }

  # ─── Input types ─────────────────────────────────────────────────────────

  input TapeoutInput {
    chipFamily: String!
    revision: String!
    processNode: String!
    targetWaferStarts: Int!
  }

  input WaferLotInput {
    chipFamily: String!
    revision: String!
    waferCount: Int!
    chamberId: String!
  }

  input TestResultInput {
    chipId: ID!
    packageLotId: ID!
    chipFamily: String!
    grade: ChipGrade!
    teopsScore: Float!
    powerW: Float!
    qualified: Boolean!
    rejectionReason: String
  }

  input ShipmentInput {
    chipFamily: String!
    quantity: Int!
    destination: Destination!
    hwVersion: String!
  }
`;
