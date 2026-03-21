import { useQuery } from "@apollo/client";
import { gql } from "@apollo/client";
import MetricCard from "../components/MetricCard";

const DESIGN_QUERY = gql`
  query Design {
    chipFamilies {
      id
      name
      targetNodes
      status
    }
    activeTapeout {
      id
      chipFamily
      revision
      processNode
      targetWaferStarts
      status
    }
  }
`;

export default function Design() {
  const { data, loading, error } = useQuery(DESIGN_QUERY, {
    pollInterval: 10000,
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading design data...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-lg border border-red-700 bg-red-500/10 p-6">
          <p className="text-red-400">Failed to load design data</p>
          <p className="mt-2 text-sm text-gray-400">{error.message}</p>
        </div>
      </div>
    );
  }

  const families = data?.chipFamilies || [];
  const activeTapeout = data?.activeTapeout;

  return (
    <div className="space-y-8 p-8">
      {activeTapeout && (
        <div className="rounded-lg border border-blue-700 bg-blue-500/10 p-6">
          <h2 className="mb-4 text-2xl font-bold">Active Tapeout</h2>
          <div className="grid grid-cols-4 gap-4">
            <MetricCard label="Chip Family" value={activeTapeout.chipFamily} />
            <MetricCard label="Revision" value={activeTapeout.revision} />
            <MetricCard label="Process Node" value={activeTapeout.processNode} />
            <MetricCard label="Target Wafer Starts" value={activeTapeout.targetWaferStarts} />
          </div>
        </div>
      )}

      <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
        <h2 className="mb-6 text-2xl font-bold">Chip Families</h2>
        <div className="space-y-3">
          {families.map((family) => (
            <div key={family.id} className="rounded-lg border border-gray-700 bg-gray-700 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold">{family.name}</h3>
                  <p className="text-sm text-gray-400">Target Nodes: {family.targetNodes}</p>
                </div>
                <div className="rounded-full bg-gray-600 px-3 py-1 text-sm font-medium">{family.status}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
