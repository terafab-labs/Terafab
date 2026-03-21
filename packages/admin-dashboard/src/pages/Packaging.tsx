import { useQuery } from "@apollo/client";
import { gql } from "@apollo/client";
import MetricCard from "../components/MetricCard";

const PACKAGE_LOTS_QUERY = gql`
  query PackageLots {
    packageLots {
      id
      packageLotId
      packageType
      dieCount
      status
      createdAt
    }
  }
`;

export default function Packaging() {
  const { data, loading, error } = useQuery(PACKAGE_LOTS_QUERY, {
    pollInterval: 15000,
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading packaging data...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-lg border border-red-700 bg-red-500/10 p-6">
          <p className="text-red-400">Failed to load packaging data</p>
        </div>
      </div>
    );
  }

  const lots = data?.packageLots || [];
  const inProgress = lots.filter((l) => l.status === "IN_PROGRESS").length;
  const completed = lots.filter((l) => l.status === "COMPLETED").length;
  const totalDies = lots.reduce((sum, l) => sum + l.dieCount, 0);

  return (
    <div className="space-y-8 p-8">
      <div className="grid grid-cols-4 gap-4">
        <MetricCard label="In Progress" value={inProgress} />
        <MetricCard label="Completed" value={completed} />
        <MetricCard label="Total Dies" value={totalDies} />
        <MetricCard label="Avg Dies/Lot" value={(totalDies / lots.length).toFixed(0)} />
      </div>

      <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
        <h2 className="mb-4 text-2xl font-bold">Package Lots</h2>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="px-4 py-3 text-left text-sm font-semibold">Lot ID</th>
                <th className="px-4 py-3 text-left text-sm font-semibold">Type</th>
                <th className="px-4 py-3 text-left text-sm font-semibold">Dies</th>
                <th className="px-4 py-3 text-left text-sm font-semibold">Status</th>
                <th className="px-4 py-3 text-left text-sm font-semibold">Created</th>
              </tr>
            </thead>
            <tbody>
              {lots.map((lot) => (
                <tr key={lot.id} className="border-b border-gray-700 hover:bg-gray-700">
                  <td className="px-4 py-3 text-sm font-mono">{lot.packageLotId}</td>
                  <td className="px-4 py-3 text-sm">{lot.packageType}</td>
                  <td className="px-4 py-3 text-sm">{lot.dieCount}</td>
                  <td className="px-4 py-3 text-sm">
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-medium ${
                        lot.status === "COMPLETED"
                          ? "bg-green-600 text-white"
                          : "bg-blue-600 text-white"
                      }`}
                    >
                      {lot.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-400">
                    {new Date(lot.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
