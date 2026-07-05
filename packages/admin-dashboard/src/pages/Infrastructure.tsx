import { useSubscription } from "@apollo/client";
import { gql } from "@apollo/client";
import StatusBadge from "../components/StatusBadge";
import { useEffect, useState } from "react";

const EQUIPMENT_ALERTS_SUBSCRIPTION = gql`
  subscription OnEquipmentAlerts($severity: AlertSeverity) {
    equipmentAlerts(severity: $severity) {
      equipmentId
      severity
      code
      message
    }
  }
`;

export default function Infrastructure() {
  const [severityFilter, setSeverityFilter] = useState<"INFO" | "WARNING" | "CRITICAL" | null>(null);

  const { data, loading } = useSubscription(EQUIPMENT_ALERTS_SUBSCRIPTION, {
    variables: { severity: severityFilter || undefined },
  });

  const [alerts, setAlerts] = useState<
    Array<{
      equipmentId: string;
      severity: string;
      code: string;
      message: string;
      timestamp: string;
    }>
  >([]);

  // Add incoming alerts to the list
  useEffect(() => {
    if (data?.equipmentAlerts) {
      setAlerts((prev) => [
        {
          ...data.equipmentAlerts,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 49), // Keep last 50
      ]);
    }
  }, [data]);

  return (
    <div className="space-y-8 p-8">
      <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-2xl font-bold">Equipment Alerts</h2>
          <div className="flex gap-2">
            {["INFO", "WARNING", "CRITICAL"].map((severity) => (
              <button
                key={severity}
                onClick={() => setSeverityFilter(severity as any)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  severityFilter === severity
                    ? "bg-blue-600 text-white"
                    : "bg-gray-700 text-gray-300 hover:bg-gray-600"
                }`}
              >
                {severity}
              </button>
            ))}
            <button
              onClick={() => setSeverityFilter(null)}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                severityFilter === null
                  ? "bg-blue-600 text-white"
                  : "bg-gray-700 text-gray-300 hover:bg-gray-600"
              }`}
            >
              All
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {alerts.length === 0 && !loading ? (
            <p className="text-center text-gray-400 py-8">No alerts received. Waiting for equipment events...</p>
          ) : (
            alerts.map((alert, idx) => (
              <div
                key={idx}
                className={`rounded-lg p-4 ${
                  alert.severity === "CRITICAL"
                    ? "border border-red-700 bg-red-500/10"
                    : alert.severity === "WARNING"
                      ? "border border-yellow-700 bg-yellow-500/10"
                      : "border border-blue-700 bg-blue-500/10"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <StatusBadge
                        status={alert.severity === "CRITICAL" ? "DOWN" : alert.severity === "WARNING" ? "DEGRADED" : "UP"}
                        size="sm"
                      />
                      <p className="font-semibold">{alert.equipmentId}</p>
                      <p className="text-sm text-gray-400">{alert.code}</p>
                    </div>
                    <p className="mt-2 text-sm">{alert.message}</p>
                  </div>
                  <p className="text-xs text-gray-400">
                    {new Date(alert.timestamp).toLocaleTimeString()}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
