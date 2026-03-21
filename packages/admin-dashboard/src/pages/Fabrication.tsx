import { useSubscription, useQuery } from "@apollo/client";
import { gql } from "@apollo/client";
import MetricCard from "../components/MetricCard";
import { TrendingUp, AlertTriangle } from "lucide-react";
import { useState, useEffect } from "react";

const WAFER_LOTS_QUERY = gql`
  query WaferLots {
    waferLots {
      id
      chipFamily
      revision
      waferCount
      status
      createdAt
    }
  }
`;

const YIELD_UPDATES_SUBSCRIPTION = gql`
  subscription OnYieldUpdates($chipFamily: String) {
    yieldUpdates(chipFamily: $chipFamily) {
      lotId
      waferIndex
      yieldPercent
      diePerWafer
      goodDie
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

export default function Fabrication() {
  const { data: lotsData, loading: lotsLoading } = useQuery(WAFER_LOTS_QUERY, {
    pollInterval: 15000,
  });

  const { data: yieldData } = useSubscription(YIELD_UPDATES_SUBSCRIPTION);
  const { data: spcData } = useSubscription(SPC_VIOLATIONS_SUBSCRIPTION);

  const [yieldEvents, setYieldEvents] = useState<any[]>([]);
  const [spcViolations, setSpcViolations] = useState<any[]>([]);

  useEffect(() => {
    if (yieldData?.yieldUpdates) {
      setYieldEvents((prev) => [yieldData.yieldUpdates, ...prev.slice(0, 24)]);
    }
  }, [yieldData]);

  useEffect(() => {
    if (spcData?.spcViolations) {
      setSpcViolations((prev) => [spcData.spcViolations, ...prev.slice(0, 24)]);
    }
  }, [spcData]);

  const lots = lotsData?.waferLots || [];
  const avgYield =
    yieldEvents.length > 0
      ? (
          yieldEvents.reduce((sum, e) => sum + e.yieldPercent, 0) / yieldEvents.length
        ).toFixed(1)
      : "N/A";

  if (lotsLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading fabrication data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-8">
      <div className="grid grid-cols-3 gap-4">
        <MetricCard label="Active Wafer Lots" value={lots.filter((l) => l.status === "IN_PROGRESS").length} />
        <MetricCard
          label="Average Yield (24h)"
          value={avgYield}
          unit="%"
          icon={<TrendingUp size={32} />}
        />
        <MetricCard
          label="Recent SPC Violations"
          value={spcViolations.length}
          icon={<AlertTriangle size={32} />}
        />
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Wafer Lots */}
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h2 className="mb-4 text-xl font-bold">Wafer Lots</h2>
          <div className="space-y-3">
            {lots.slice(0, 5).map((lot) => (
              <div key={lot.id} className="rounded-lg border border-gray-700 bg-gray-700 p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold">{lot.id}</h4>
                    <p className="text-sm text-gray-400">
                      {lot.chipFamily} • {lot.waferCount} wafers
                    </p>
                  </div>
                  <div className="rounded-full bg-blue-600 px-2 py-1 text-xs font-medium">
                    {lot.status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Events */}
        <div className="space-y-4">
          {/* Yield Updates */}
          <div className="rounded-lg border border-green-700 bg-green-500/10 p-6">
            <h2 className="mb-3 text-lg font-bold">Recent Yield Updates</h2>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {yieldEvents.slice(0, 5).map((event, idx) => (
                <div key={idx} className="rounded bg-gray-700 p-2 text-sm">
                  <p className="font-semibold">{event.lotId}</p>
                  <p className="text-xs text-gray-400">
                    Wafer {event.waferIndex}: {event.yieldPercent.toFixed(1)}% yield
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* SPC Violations */}
          <div className="rounded-lg border border-red-700 bg-red-500/10 p-6">
            <h2 className="mb-3 text-lg font-bold">SPC Violations</h2>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {spcViolations.slice(0, 5).map((violation, idx) => (
                <div key={idx} className="rounded bg-gray-700 p-2 text-sm">
                  <p className="font-semibold">{violation.lotId}</p>
                  <p className="text-xs text-gray-400">
                    {violation.parameter}: {violation.value.toFixed(2)} ({violation.rule})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
