import StatusBadge from "./StatusBadge";
import MetricCard from "./MetricCard";
import { Activity, AlertTriangle } from "lucide-react";

interface LayerHealth {
  layer: string;
  status: "UP" | "DOWN" | "DEGRADED" | "UNKNOWN";
  activeItems: number;
  alerts: number;
  throughput24h: number;
}

interface LayerHealthCardProps {
  health: LayerHealth;
}

export default function LayerHealthCard({ health }: LayerHealthCardProps) {
  return (
    <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-lg font-semibold">{health.layer}</h3>
        <StatusBadge status={health.status} size="sm" />
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-4">
          <div>
            <p className="text-sm text-gray-400">Active Items</p>
            <p className="mt-1 text-2xl font-bold">{health.activeItems}</p>
          </div>
          <div>
            <p className="text-sm text-gray-400 flex items-center gap-1">
              <AlertTriangle size={14} /> Alerts
            </p>
            <p className="mt-1 text-2xl font-bold text-yellow-400">{health.alerts}</p>
          </div>
          <div>
            <p className="text-sm text-gray-400 flex items-center gap-1">
              <Activity size={14} /> 24h Items
            </p>
            <p className="mt-1 text-2xl font-bold">{health.throughput24h}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
