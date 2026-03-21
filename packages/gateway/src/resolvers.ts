/**
 * Gateway resolvers — each resolver calls the appropriate layer service
 * via HTTP. Layer services are discovered via env vars: L1_URL … L6_URL.
 *
 * In production, replace fetch calls with gRPC stubs or use Apollo Federation
 * subgraph composition via @apollo/gateway for automatic schema stitching.
 */

import { withFilter } from "graphql-subscriptions";
import { getPubSub, SUBSCRIPTION_CHANNELS } from "./pubsub";

const LAYER_URLS = {
  l1: process.env.L1_URL ?? "https://l1.terafab.x.ai",
  l2: process.env.L2_URL ?? "https://l2.terafab.x.ai",
  l3: process.env.L3_URL ?? "https://l3.terafab.x.ai",
  l4: process.env.L4_URL ?? "https://l4.terafab.x.ai",
  l5: process.env.L5_URL ?? "https://l5.terafab.x.ai",
  l6: process.env.L6_URL ?? "https://l6.terafab.x.ai",
};

async function callLayer(layer: keyof typeof LAYER_URLS, path: string, options?: RequestInit) {
  const url = `${LAYER_URLS[layer]}${path}`;
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) throw new Error(`Layer ${layer} returned ${res.status} for ${path}`);
  return res.json();
}

export const resolvers = {
  Query: {
    // ── L1 ────────────────────────────────────────────────────────────────
    infrastructureStatus: () => callLayer("l1", "/status"),
    powerZones: () => callLayer("l1", "/power-zones"),
    equipment: (_: unknown, { id }: { id: string }) => callLayer("l1", `/equipment/${id}`),

    // ── L2 ────────────────────────────────────────────────────────────────
    chipFamilies: () => callLayer("l2", "/chip-families"),
    designRevisions: (_: unknown, { chipFamily }: { chipFamily: string }) =>
      callLayer("l2", `/revisions?chipFamily=${chipFamily}`),
    activeTapeout: () => callLayer("l2", "/tapeout/active"),

    // ── L3 ────────────────────────────────────────────────────────────────
    waferLots: (_: unknown, { status }: { status?: string }) =>
      callLayer("l3", `/lots${status ? `?status=${status}` : ""}`),
    waferLot: (_: unknown, { id }: { id: string }) => callLayer("l3", `/lots/${id}`),
    yieldSummary: (_: unknown, { chipFamily, days }: { chipFamily: string; days: number }) =>
      callLayer("l3", `/yield/summary?chipFamily=${chipFamily}&days=${days}`),

    // ── L4 ────────────────────────────────────────────────────────────────
    packageLots: (_: unknown, { status }: { status?: string }) =>
      callLayer("l4", `/lots${status ? `?status=${status}` : ""}`),
    packageLot: (_: unknown, { id }: { id: string }) => callLayer("l4", `/lots/${id}`),

    // ── L5 ────────────────────────────────────────────────────────────────
    chipQualifications: (_: unknown, { chipFamily, grade }: { chipFamily?: string; grade?: string }) => {
      const params = new URLSearchParams();
      if (chipFamily) params.set("chipFamily", chipFamily);
      if (grade) params.set("grade", grade);
      return callLayer("l5", `/qualifications?${params}`);
    },
    reliabilityStats: (_: unknown, { chipFamily }: { chipFamily: string }) =>
      callLayer("l5", `/reliability/stats?chipFamily=${chipFamily}`),

    // ── L6 ────────────────────────────────────────────────────────────────
    shipments: (_: unknown, { destination }: { destination?: string }) =>
      callLayer("l6", `/shipments${destination ? `?destination=${destination}` : ""}`),
    fleetHealth: (_: unknown, { destination }: { destination: string }) =>
      callLayer("l6", `/fleet/health?destination=${destination}`),
    supplyForecast: (_: unknown, { weeks }: { weeks: number }) =>
      callLayer("l6", `/supply/forecast?weeks=${weeks}`),

    // ── Cross-layer ────────────────────────────────────────────────────────
    chipLifecycle: async (_: unknown, { chipId }: { chipId: string }) => {
      // Fan out across layers in parallel, stitch together
      const [qualification, fleetTelemetry] = await Promise.all([
        callLayer("l5", `/qualifications/${chipId}`).catch(() => null),
        callLayer("l6", `/fleet/telemetry?chipId=${chipId}`).catch(() => []),
      ]);

      const packageLotId = qualification?.packageLotId;
      const [packageLot] = await Promise.all([
        packageLotId ? callLayer("l4", `/lots/${packageLotId}`).catch(() => null) : null,
      ]);

      const waferLotId = packageLot?.waferLotId;
      const waferLot = waferLotId
        ? await callLayer("l3", `/lots/${waferLotId}`).catch(() => null)
        : null;

      const shipment = await callLayer("l6", `/shipments?chipId=${chipId}`)
        .then((s: unknown[]) => s[0] ?? null)
        .catch(() => null);

      return {
        chipId,
        chipFamily: qualification?.chipFamily ?? waferLot?.chipFamily ?? "unknown",
        waferLot,
        packageLot,
        qualification,
        shipment,
        fleetTelemetry,
      };
    },

    layerHealthSummary: async () => {
      const [l1, l2, l3, l4, l5, l6] = await Promise.all([
        callLayer("l1", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
        callLayer("l2", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
        callLayer("l3", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
        callLayer("l4", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
        callLayer("l5", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
        callLayer("l6", "/health").catch(() => ({ status: "DOWN", activeItems: 0, alerts: 0, throughput24h: 0 })),
      ]);
      return {
        l1: { layer: "L1", ...l1 },
        l2: { layer: "L2", ...l2 },
        l3: { layer: "L3", ...l3 },
        l4: { layer: "L4", ...l4 },
        l5: { layer: "L5", ...l5 },
        l6: { layer: "L6", ...l6 },
        updatedAt: new Date().toISOString(),
      };
    },
  },

  Mutation: {
    submitTapeout: (_: unknown, { input }: { input: unknown }) =>
      callLayer("l2", "/tapeout", { method: "POST", body: JSON.stringify(input) }),

    startWaferLot: (_: unknown, { input }: { input: unknown }) =>
      callLayer("l3", "/lots", { method: "POST", body: JSON.stringify(input) }),

    updateRecipe: (_: unknown, { lotId, recipeId }: { lotId: string; recipeId: string }) =>
      callLayer("l3", `/lots/${lotId}/recipe`, { method: "PATCH", body: JSON.stringify({ recipeId }) }),

    submitTestResult: (_: unknown, { input }: { input: unknown }) =>
      callLayer("l5", "/qualifications", { method: "POST", body: JSON.stringify(input) }),

    createShipment: (_: unknown, { input }: { input: unknown }) =>
      callLayer("l6", "/shipments", { method: "POST", body: JSON.stringify(input) }),
  },

  Subscription: {
    // Equipment alerts with optional severity filter
    equipmentAlerts: {
      subscribe: withFilter(
        () => getPubSub().asyncIterator([SUBSCRIPTION_CHANNELS.EQUIPMENT_ALERTS]),
        (payload, args) => {
          if (!args.severity) return true;
          return payload.equipmentAlerts.severity === args.severity;
        }
      ),
    },

    // Yield updates with optional chipFamily filter
    yieldUpdates: {
      subscribe: withFilter(
        () => getPubSub().asyncIterator([SUBSCRIPTION_CHANNELS.YIELD_UPDATES]),
        async (payload, args) => {
          if (!args.chipFamily) return true;
          // In a real app, you'd query L3 to get chipFamily for the lot
          // For now, we allow all and let the client filter
          return true;
        }
      ),
    },

    // SPC violations (no filtering in schema, but ready to add)
    spcViolations: {
      subscribe: () => getPubSub().asyncIterator([SUBSCRIPTION_CHANNELS.SPC_VIOLATIONS]),
    },

    // Chip qualified with optional grade filter
    chipQualified: {
      subscribe: withFilter(
        () => getPubSub().asyncIterator([SUBSCRIPTION_CHANNELS.CHIP_QUALIFIED]),
        (payload, args) => {
          if (!args.grade) return true;
          return payload.chipQualified.grade === args.grade;
        }
      ),
    },

    // Fleet telemetry with optional destination filter
    fleetTelemetry: {
      subscribe: withFilter(
        () => getPubSub().asyncIterator([SUBSCRIPTION_CHANNELS.FLEET_TELEMETRY]),
        async (payload, args) => {
          if (!args.destination) return true;
          // In a real app, you'd query L6 shipments to get destination for the chip
          // For now, we allow all and let the client filter
          return true;
        }
      ),
    },
  },
};
