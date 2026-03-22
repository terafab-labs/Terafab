![TeraFab Banner](./public/images/banner.png)

# TeraFab Coordination Layer (TCL)

The integration backbone connecting all six Terafab manufacturing layers into a single, observable, event-driven platform.

**Partnerships:** [@xai](https://x.ai) · [@spaceX](https://spacex.com) · [@tesla](https://tesla.com)

[![Tesla Team](https://img.shields.io/badge/Tesla-Team-FF0000?style=flat-square)](https://tesla.com)
[![SpaceX Team](https://img.shields.io/badge/SpaceX-Team-005BAC?style=flat-square)](https://spacex.com)
[![xAI Team](https://img.shields.io/badge/xAI-Team-000000?style=flat-square)](https://x.ai)
[![GitHub terafablabs](https://img.shields.io/badge/GitHub-terafablabs-181717?style=flat-square&logo=github)](https://github.com/terafablabs)

**Contract Address:**
```
26fojn5CpMggCRpkvqjNbWqxkH3UiuobrGZuuQr8pump
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    TCL Gateway  :4000                                   │
│             GraphQL API  ·  Unified query across all layers             │
└────────┬──────────┬──────────┬──────────┬──────────┬──────────┬────────┘
         │          │          │          │          │          │
    REST/HTTP   REST/HTTP  REST/HTTP  REST/HTTP  REST/HTTP  REST/HTTP
         │          │          │          │          │          │
    ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐ ┌────┴───┐
    │  L1    │ │  L2    │ │  L3    │ │  L4    │ │  L5    │ │  L6    │
    │ Infra  │ │ Design │ │  Fab   │ │  Pkg   │ │  Test  │ │Product │
    │ :4001  │ │ :4002  │ │ :4003  │ │ :4004  │ │ :4005  │ │ :4006  │
    └────┬───┘ └────┬───┘ └────┬───┘ └────┬───┘ └────┬───┘ └────┬───┘
         │          │          │          │          │          │
         └──────────┴──────────┴──────────┴──────────┴──────────┘
                                     │
                            ┌────────┴────────┐
                            │   Apache Kafka   │
                            │  Event Backbone  │
                            └────────┬────────┘
                                     │
                  ┌──────────────────┼──────────────────┐
             ┌────┴────┐        ┌────┴────┐        ┌────┴────┐
             │Postgres │        │ Redis   │        │Postgres │
             │(L1,L3,  │        │ Cache + │        │(L2,L5)  │
             │ L4,L6)  │        │ Pub/Sub │        │         │
             │TimescaleDB       └─────────┘        │Postgres │
             └─────────┘                           └─────────┘
```

### Event Flow (happy path)

```
L2 Design ──[TAPEOUT_SUBMITTED]──► L3 Fabrication
L3 Fab ────[WAFER_LOT_STARTED]───► L4 Packaging (queued)
L3 Fab ────[YIELD_MEASUREMENT]───► L2 Design (DFM feedback loop)
L3 Fab ────[SPC_VIOLATION]───────► L1 Infrastructure (equip alert)
L4 Pkg ────[PACKAGE_LOT_COMPLETED]► L5 Testing (auto-queue)
L5 Test ───[CHIP_QUALIFIED]──────► L6 Product (inventory update)
L6 Product [CHIP_SHIPPED]────────► L2 Design (supply signal)
L6 Product [FLEET_TELEMETRY]─────► L2 Design (perf → next silicon rev)
```

---

## Tech Stack

| Concern | Technology |
|---|---|
| Event backbone | Apache Kafka (Confluent) |
| API gateway | GraphQL (Apollo Server 4) |
| Layer services | TypeScript + Express |
| Time-series data | TimescaleDB (L1, L3, L4, L6) |
| Relational data | PostgreSQL 16 (L2, L5) |
| Real-time cache | Redis 7 |
| Schema validation | Zod |
| Monorepo build | Turborepo |
| Container runtime | Docker Compose (dev) / Kubernetes (prod) |

---

## Packages

| Package | Port | Responsibility |
|---|---|---|
| `@tcl/shared` | — | Event schemas, Kafka helpers, topic registry |
| `@tcl/gateway` | 4000 | GraphQL supergraph, cross-layer queries |
| `@tcl/l1-infrastructure` | 4001 | Power, cleanroom, SCADA telemetry |
| `@tcl/l2-design` | 4002 | EDA integration, PDK, tapeout submission |
| `@tcl/l3-fabrication` | 4003 | MES, wafer lots, yield, SPC |
| `@tcl/l4-packaging` | 4004 | 3D stacking, chiplet assembly, thermal |
| `@tcl/l5-testing` | 4005 | ATE, qualification, reliability |
| `@tcl/l6-product` | 4006 | Fleet telemetry, OTA, supply forecast |

---

## Kafka Topics

All topics follow `terafab.<layer>.<domain>.<event>`:

| Layer | Key Topics |
|---|---|
| L1 | `terafab.l1.power.reading` · `terafab.l1.equipment.alert` |
| L2 | `terafab.l2.tapeout.submitted` · `terafab.l2.dfm.feedback` |
| L3 | `terafab.l3.wafer.lot-started` · `terafab.l3.yield.measurement` · `terafab.l3.spc.violation` |
| L4 | `terafab.l4.package.lot-completed` · `terafab.l4.thermal.check` |
| L5 | `terafab.l5.chip.qualified` · `terafab.l5.chip.rejected` · `terafab.l5.reliability.result` |
| L6 | `terafab.l6.chip.shipped` · `terafab.l6.fleet.telemetry` · `terafab.l6.supply.forecast` |

Full topic registry: [packages/shared/src/topics.ts](packages/shared/src/topics.ts)
Full event schemas: [packages/shared/src/events.ts](packages/shared/src/events.ts)

---

## Getting Started

### Prerequisites
- Node.js 20+
- Docker + Docker Compose

### Run locally

```bash
# Start all infrastructure (Kafka, Postgres, Redis)
npm run infra:up

# Install dependencies
npm install

# Build shared package first
npm run build --workspace=packages/shared

# Start all services in dev/watch mode
npm run dev
```

### Services & UIs

| Service | URL |
|---|---|
| GraphQL Gateway | https://terafab.x.ai/graphql |
| Kafka UI | https://kafka.terafab.x.ai |
| L1 Infrastructure | https://l1.terafab.x.ai/health |
| L2 Design | https://l2.terafab.x.ai/health |
| L3 Fabrication | https://l3.terafab.x.ai/health |
| L4 Packaging | https://l4.terafab.x.ai/health |
| L5 Testing | https://l5.terafab.x.ai/health |
| L6 Product | https://l6.terafab.x.ai/health |

### Example GraphQL query

```graphql
# Full chip lifecycle trace — from silicon to fleet
query ChipLifecycle($chipId: ID!) {
  chipLifecycle(chipId: $chipId) {
    chipFamily
    waferLot { id status yieldMeasurements { yieldPercent } }
    packageLot { packageType thermalChecks { pass maxTempC } }
    qualification { grade teopsScore powerW qualified }
    shipment { destination hwVersion shippedAt }
    fleetTelemetry { inferenceLatencyMs powerW thermalThrottling }
  }
}

# Cross-layer health dashboard
query LayerHealth {
  layerHealthSummary {
    l1 { status activeItems alerts throughput24h }
    l2 { status activeItems alerts throughput24h }
    l3 { status activeItems alerts throughput24h }
    l4 { status activeItems alerts throughput24h }
    l5 { status activeItems alerts throughput24h }
    l6 { status activeItems alerts throughput24h }
  }
}

# Yield trend with DFM feedback
query YieldTrend {
  yieldSummary(chipFamily: "AI5", days: 30) {
    avgYieldPercent totalGoodDie trendDirection
  }
  fleetHealth(destination: VEHICLE) {
    avgInferenceLatencyMs avgPowerW thermalThrottlingPercent
  }
}
```

---

## Layer Interconnection Map

```
┌──────────────────────────────────────────────────────────────────────┐
│  L2 Design publishes tapeout  ──────────────────────────────────────►│
│                                                       L3 auto-queues  │
│                                                       wafer lots      │
│                                                            │          │
│  L3 streams yield data back ◄───────────────────────────►│          │
│  (DFM feedback loop: if yield                        L3 fab runs     │
│   drops below threshold, L2                          24/7, publishes  │
│   designers are alerted)                             lot-completed    │
│                                                            │          │
│  L4 auto-queues packaging ◄────────────────────────────── │          │
│  when lot completes                                   L4 packages     │
│                                                       chips, publishes│
│                                                       pkg-completed   │
│                                                            │          │
│  L5 auto-queues testing ◄──────────────────────────────── │          │
│  from L4 completion                                   L5 qualifies,  │
│                                                       publishes       │
│                                                       chip-qualified  │
│                                                            │          │
│  L6 updates inventory ◄────────────────────────────────── │          │
│  ships to vehicles/robots/Dojo                        L6 tracks fleet│
│                                                       telemetry,      │
│                                                       feeds back to   │
│                                                       L2 for AI6 rev │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Adding a New Layer Service

1. Create `packages/l<N>-<name>/` following the l3-fabrication pattern
2. Add topics to `packages/shared/src/topics.ts`
3. Add event schemas to `packages/shared/src/events.ts`
4. Add routes and types to the GraphQL gateway schema + resolvers
5. Add the service to `docker-compose.yml`
6. Add the package to the root `package.json` workspaces

---

## Production Considerations

- Replace Docker Compose with **Kubernetes** (Helm charts in `/infra/helm/`)
- Use **Confluent Cloud** or **MSK** instead of self-hosted Kafka
- Add **Schema Registry** for Avro/Protobuf event schema enforcement
- Switch REST inter-service calls to **gRPC** for lower latency
- Add **OpenTelemetry** tracing — correlationId flows through all Kafka events
- Use **Apollo Federation** `@apollo/gateway` for proper subgraph composition
- Secure with **mTLS** between services + **JWT** at the gateway
