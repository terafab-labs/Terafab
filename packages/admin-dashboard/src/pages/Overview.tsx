import { useQuery, useSubscription } from "@apollo/client";
import { gql } from "@apollo/client";
import LayerHealthCard from "../components/LayerHealthCard";
import MetricCard from "../components/MetricCard";
import { AlertTriangle, TrendingUp } from "lucide-react";

const LAYER_HEALTH_QUERY = gql`
  query LayerHealth {
    layerHealthSummary {
      l1 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
      l2 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
      l3 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
      l4 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
      l5 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
      l6 {
        layer
        status
        activeItems
        alerts
        throughput24h
      }
    }
  }
`;

const SPC_VIOLATIONS_SUBSCRIPTION = gql`
  subscription OnSpcViolations {
    spcViolations {
      lotId
      processStep
      parameter
      value
      ucl
      lcl
      rule
    }
  }
`;

const CHIP_QUALIFIED_SUBSCRIPTION = gql`
  subscription OnChipQualified {
    chipQualified {
      chipId
      chipFamily
      grade
      qualified
    }
  }
`;

export default function Overview() {
  const { data, loading, error, refetch } = useQuery(LAYER_HEALTH_QUERY, {
    pollInterval: 5000, // Fallback polling
  });

  // Subscribe to SPC violations for real-time alerts
  const { data: spcData } = useSubscription(SPC_VIOLATIONS_SUBSCRIPTION);

  // Subscribe to chip qualifications for real-time updates
  const { data: qualData } = useSubscription(CHIP_QUALIFIED_SUBSCRIPTION);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="mb-4 h-12 w-12 animate-spin rounded-full border-4 border-gray-700 border-t-blue-500"></div>
          <p className="text-gray-400">Loading layer health...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="rounded-lg border border-red-700 bg-red-500/10 p-6 text-center">
          <p className="text-red-400">Failed to load layer health</p>
          <p className="mt-2 text-sm text-gray-400">{error.message}</p>
          <button
            onClick={() => refetch()}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const health = data?.layerHealthSummary;
  const layers = [health?.l1, health?.l2, health?.l3, health?.l4, health?.l5, health?.l6].filter(Boolean);

  const totalAlerts = layers.reduce((sum, layer) => sum + (layer?.alerts || 0), 0);
  const totalActiveItems = layers.reduce((sum, layer) => sum + (layer?.activeItems || 0), 0);

  return (
    <div className="space-y-8 p-8">
      {/* Summary Metrics */}
      <div className="grid grid-cols-4 gap-4">
        <MetricCard label="Total Layers UP" value={layers.filter((l) => l?.status === "UP").length} />
        <MetricCard label="Active Items" value={totalActiveItems} />
        <MetricCard label="Alerts" value={totalAlerts} icon={<AlertTriangle size={32} />} />
        <MetricCard label="Real-time Connected" value="Yes" />
      </div>

      {/* Recent Events */}
      {(spcData || qualData) && (
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h3 className="mb-4 text-lg font-semibold">Real-time Events</h3>
          <div className="space-y-2">
            {spcData?.spcViolations && (
              <div className="rounded bg-red-500/10 p-3 text-sm text-red-300">
                <strong>SPC Violation:</strong> {spcData.spcViolations.parameter} in lot {spcData.spcViolations.lotId}
              </div>
            )}
            {qualData?.chipQualified && (
              <div
                className={`rounded p-3 text-sm ${
                  qualData.chipQualified.qualified
                    ? "bg-green-500/10 text-green-300"
                    : "bg-red-500/10 text-red-300"
                }`}
              >
                <strong>Chip {qualData.chipQualified.qualified ? "Qualified" : "Rejected"}:</strong>{" "}
                {qualData.chipQualified.chipId} ({qualData.chipQualified.grade})
              </div>
            )}
          </div>
        </div>
      )}

      {/* Layer Health Grid */}
      <div>
        <h2 className="mb-4 text-2xl font-bold">Layer Health Status</h2>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {layers.map((layer) => (
            <LayerHealthCard key={layer.layer} health={layer} />
          ))}
        </div>
      </div>
    </div>
  );
}
