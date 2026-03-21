import { useSubscription, useQuery } from "@apollo/client";
import { gql } from "@apollo/client";
import { useState, useEffect } from "react";

const QUALIFICATIONS_QUERY = gql`
  query Qualifications {
    chipQualifications {
      chipId
      packageLotId
      chipFamily
      grade
      teopsScore
      powerW
      qualified
    }
  }
`;

const CHIP_QUALIFIED_SUBSCRIPTION = gql`
  subscription OnChipQualified($grade: ChipGrade) {
    chipQualified(grade: $grade) {
      chipId
      packageLotId
      chipFamily
      grade
      teopsScore
      powerW
      qualified
      rejectionReason
    }
  }
`;

export default function Testing() {
  const { data: qualsData, loading } = useQuery(QUALIFICATIONS_QUERY, {
    pollInterval: 15000,
  });

  const [gradeFilter, setGradeFilter] = useState<string | null>(null);
  const { data: qualData } = useSubscription(CHIP_QUALIFIED_SUBSCRIPTION, {
    variables: { grade: (gradeFilter as any) || undefined },
  });

  const [qualifications, setQualifications] = useState<any[]>([]);

  useEffect(() => {
    if (qualData?.chipQualified) {
      setQualifications((prev) => [
        {
          ...qualData.chipQualified,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 24),
      ]);
    }
  }, [qualData]);

  const quals = qualsData?.chipQualifications || [];
  const qualified = quals.filter((q) => q.qualified).length;
  const rejected = quals.filter((q) => !q.qualified).length;

  if (loading && quals.length === 0) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading testing data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-8">
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Qualified</p>
          <p className="mt-2 text-3xl font-bold text-green-400">{qualified}</p>
        </div>
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Rejected</p>
          <p className="mt-2 text-3xl font-bold text-red-400">{rejected}</p>
        </div>
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-sm text-gray-400">Pass Rate</p>
          <p className="mt-2 text-3xl font-bold">
            {((qualified / (qualified + rejected)) * 100).toFixed(1)}%
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Qualifications List */}
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h2 className="mb-4 text-xl font-bold">All Qualifications</h2>
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {quals.slice(0, 10).map((qual) => (
              <div
                key={qual.chipId}
                className={`rounded-lg p-3 ${
                  qual.qualified ? "border border-green-700 bg-green-500/10" : "border border-red-700 bg-red-500/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-mono text-sm font-semibold">{qual.chipId}</p>
                    <p className="text-xs text-gray-400">{qual.grade} grade</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">{qual.teopsScore.toFixed(1)} TEOPS</p>
                    <p className="text-xs text-gray-400">{qual.powerW.toFixed(1)}W</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Real-time Qualifications */}
        <div className="rounded-lg border border-blue-700 bg-blue-500/10 p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-bold">Real-time Events</h2>
            <div className="flex gap-2">
              {["automotive", "industrial", "commercial"].map((grade) => (
                <button
                  key={grade}
                  onClick={() => setGradeFilter(gradeFilter === grade ? null : grade)}
                  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                    gradeFilter === grade
                      ? "bg-blue-600 text-white"
                      : "bg-gray-700 text-gray-300 hover:bg-gray-600"
                  }`}
                >
                  {grade}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {qualifications.slice(0, 10).map((qual, idx) => (
              <div
                key={idx}
                className={`rounded-lg p-3 ${
                  qual.qualified ? "border border-green-700 bg-green-500/10" : "border border-red-700 bg-red-500/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-mono text-sm font-semibold">{qual.chipId}</p>
                    <p className="text-xs text-gray-400">{qual.grade} • {qual.chipFamily}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold">
                      {qual.qualified ? "✓ Qualified" : "✗ Rejected"}
                    </p>
                    <p className="text-xs text-gray-400">
                      {new Date(qual.timestamp).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
