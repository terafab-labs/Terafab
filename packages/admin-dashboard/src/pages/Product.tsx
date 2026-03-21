import { useSubscription, useQuery } from "@apollo/client";
import { gql } from "@apollo/client";
import { useState, useEffect } from "react";

const SHIPMENTS_QUERY = gql`
  query Shipments {
    shipments {
      id
      shipmentId
      chipFamily
      quantity
      destination
      hwVersion
      createdAt
    }
  }
`;

const FLEET_TELEMETRY_SUBSCRIPTION = gql`
  subscription OnFleetTelemetry($destination: Destination) {
    fleetTelemetry(destination: $destination) {
      vehicleId
      chipId
      chipFamily
      inferenceLatencyMs
      powerW
      thermalThrottling
    }
  }
`;

export default function Product() {
  const { data: shipmentsData, loading: shipmentsLoading } = useQuery(SHIPMENTS_QUERY, {
    pollInterval: 20000,
  });

  const [destination, setDestination] = useState<string | null>(null);
  const { data: telemetryData } = useSubscription(FLEET_TELEMETRY_SUBSCRIPTION, {
    variables: { destination: (destination as any) || undefined },
  });

  const [telemetryEvents, setTelemetryEvents] = useState<any[]>([]);

  useEffect(() => {
    if (telemetryData?.fleetTelemetry) {
      setTelemetryEvents((prev) => [
        {
          ...telemetryData.fleetTelemetry,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 49),
      ]);
    }
  }, [telemetryData]);

  const shipments = shipmentsData?.shipments || [];
  const destinations = ["vehicle", "optimus", "dojo", "robotaxi", "xai"];

  const avgLatency =
    telemetryEvents.length > 0
      ? (
          telemetryEvents.reduce((sum, e) => sum + e.inferenceLatencyMs, 0) /
          telemetryEvents.length
        ).toFixed(1)
      : "N/A";

  const thermalIssues = telemetryEvents.filter((e) => e.thermalThrottling).length;

  if (shipmentsLoading && shipments.length === 0) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading product data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-8">
      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Total Shipments</p>
          <p className="mt-2 text-3xl font-bold">{shipments.length}</p>
        </div>
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Avg Inference (24h)</p>
          <p className="mt-2 text-3xl font-bold">{avgLatency} <span className="text-lg text-gray-400">ms</span></p>
        </div>
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Thermal Throttling Events</p>
          <p className="mt-2 text-3xl font-bold text-yellow-400">{thermalIssues}</p>
        </div>
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Real-time Fleet Data</p>
          <p className="mt-2 text-3xl font-bold text-green-400">{telemetryEvents.length}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Shipments */}
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h2 className="mb-4 text-xl font-bold">Recent Shipments</h2>
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {shipments.slice(0, 8).map((shipment) => (
              <div key={shipment.id} className="rounded-lg border border-gray-700 bg-gray-700 p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-mono text-sm font-semibold">{shipment.shipmentId}</p>
                    <p className="text-xs text-gray-400">
                      {shipment.chipFamily} • {shipment.quantity} chips
                    </p>
                  </div>
                  <div className="rounded-full bg-blue-600 px-2 py-1 text-xs font-medium">
                    {shipment.destination}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Fleet Telemetry */}
        <div className="space-y-4">
          <div className="rounded-lg border border-purple-700 bg-purple-500/10 p-6">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-lg font-bold">Fleet Telemetry Stream</h2>
              <span className="text-xs text-purple-400">Live</span>
            </div>
            <div className="mb-3 flex flex-wrap gap-1">
              {destinations.map((dest) => (
                <button
                  key={dest}
                  onClick={() => setDestination(destination === dest ? null : dest)}
                  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                    destination === dest
                      ? "bg-purple-600 text-white"
                      : "bg-gray-700 text-gray-300 hover:bg-gray-600"
                  }`}
                >
                  {dest}
                </button>
              ))}
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {telemetryEvents.slice(0, 10).map((event, idx) => (
                <div
                  key={idx}
                  className={`rounded bg-gray-700 p-2 text-xs ${
                    event.thermalThrottling ? "border-l-2 border-yellow-500" : ""
                  }`}
                >
                  <div className="font-mono font-semibold">{event.vehicleId}</div>
                  <div className="mt-1 text-gray-300">
                    {event.inferenceLatencyMs.toFixed(1)}ms latency • {event.powerW.toFixed(1)}W
                    {event.thermalThrottling && " ⚠ Thermal"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
