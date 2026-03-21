import { useParams } from "react-router-dom";
import { useQuery } from "@apollo/client";
import { gql } from "@apollo/client";

const CHIP_LIFECYCLE_QUERY = gql`
  query ChipLifecycle($chipId: String!) {
    chipLifecycle(chipId: $chipId) {
      chipId
      chipFamily
      waferLot {
        id
        status
      }
      packageLot {
        id
        status
      }
      qualification {
        qualified
        grade
      }
      shipment {
        destination
      }
    }
  }
`;

export default function ChipLifecycle() {
  const { chipId } = useParams<{ chipId: string }>();
  const { data, loading, error } = useQuery(CHIP_LIFECYCLE_QUERY, {
    variables: { chipId: chipId || "" },
    skip: !chipId,
  });

  if (!chipId) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">No chip ID provided</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-gray-400">Loading chip lifecycle...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-lg border border-red-700 bg-red-500/10 p-6">
          <p className="text-red-400">Failed to load chip lifecycle</p>
          <p className="mt-2 text-sm text-gray-400">{error.message}</p>
        </div>
      </div>
    );
  }

  const lifecycle = data?.chipLifecycle;

  if (!lifecycle) {
    return (
      <div className="p-8">
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <p className="text-gray-400">Chip not found</p>
        </div>
      </div>
    );
  }

  const stages = [
    { name: "Fabrication", status: lifecycle.waferLot?.status, icon: "🏭" },
    { name: "Packaging", status: lifecycle.packageLot?.status, icon: "📦" },
    { name: "Testing", status: lifecycle.qualification?.qualified ? "QUALIFIED" : "FAILED", icon: "🧪" },
    { name: "Shipping", status: lifecycle.shipment ? "SHIPPED" : "PENDING", icon: "🚚" },
  ];

  return (
    <div className="space-y-8 p-8">
      <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
        <h2 className="mb-2 text-2xl font-bold">{chipId}</h2>
        <p className="text-sm text-gray-400">{lifecycle.chipFamily}</p>
      </div>

      {/* Lifecycle Timeline */}
      <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
        <h3 className="mb-6 text-xl font-bold">Lifecycle Journey</h3>
        <div className="space-y-4">
          {stages.map((stage, idx) => (
            <div key={idx} className="flex items-center gap-4">
              <div className="text-3xl">{stage.icon}</div>
              <div className="flex-1">
                <h4 className="font-semibold">{stage.name}</h4>
                <p className="text-sm text-gray-400">{stage.status || "PENDING"}</p>
              </div>
              <div
                className={`rounded-full px-3 py-1 text-sm font-medium ${
                  stage.status
                    ? "bg-green-500/20 text-green-400"
                    : "bg-gray-700 text-gray-400"
                }`}
              >
                {stage.status ? "✓" : "○"}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Details */}
      <div className="grid grid-cols-2 gap-6">
        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h3 className="mb-4 font-bold">Fabrication Details</h3>
          {lifecycle.waferLot ? (
            <div>
              <p className="text-sm text-gray-400">Wafer Lot ID</p>
              <p className="font-mono font-semibold">{lifecycle.waferLot.id}</p>
              <p className="mt-2 text-sm text-gray-400">Status</p>
              <p className="font-semibold">{lifecycle.waferLot.status}</p>
            </div>
          ) : (
            <p className="text-gray-400">No fabrication data</p>
          )}
        </div>

        <div className="rounded-lg border border-gray-700 bg-gray-800 p-6">
          <h3 className="mb-4 font-bold">Qualification Details</h3>
          {lifecycle.qualification ? (
            <div>
              <p className="text-sm text-gray-400">Grade</p>
              <p className="font-semibold">{lifecycle.qualification.grade}</p>
              <p className="mt-2 text-sm text-gray-400">Status</p>
              <p className={`font-semibold ${lifecycle.qualification.qualified ? "text-green-400" : "text-red-400"}`}>
                {lifecycle.qualification.qualified ? "QUALIFIED" : "FAILED"}
              </p>
            </div>
          ) : (
            <p className="text-gray-400">No qualification data</p>
          )}
        </div>
      </div>
    </div>
  );
}
