import { CheckCircle, AlertCircle, XCircle, Clock } from "lucide-react";

interface StatusBadgeProps {
  status: "UP" | "DOWN" | "DEGRADED" | "UNKNOWN";
  size?: "sm" | "md" | "lg";
}

export default function StatusBadge({ status, size = "md" }: StatusBadgeProps) {
  const statusConfig = {
    UP: { icon: CheckCircle, color: "text-green-400", bg: "bg-green-500/10" },
    DOWN: { icon: XCircle, color: "text-red-400", bg: "bg-red-500/10" },
    DEGRADED: { icon: AlertCircle, color: "text-yellow-400", bg: "bg-yellow-500/10" },
    UNKNOWN: { icon: Clock, color: "text-gray-400", bg: "bg-gray-500/10" },
  };

  const config = statusConfig[status];
  const Icon = config.icon;

  const sizeClass = {
    sm: "text-xs p-1",
    md: "text-sm p-2",
    lg: "text-base p-3",
  }[size];

  return (
    <div className={`flex items-center gap-2 rounded-full ${config.bg} ${sizeClass}`}>
      <Icon size={size === "sm" ? 12 : size === "md" ? 16 : 20} className={config.color} />
      <span className="font-medium">{status}</span>
    </div>
  );
}
