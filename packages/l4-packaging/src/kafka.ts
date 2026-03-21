import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { db } from "./db.js";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l4-packaging",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L3 wafer lot completions to auto-queue packaging
  const consumer = kafka.consumer({ groupId: "l4-packaging" });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.L3.WAFER_LOT_COMPLETED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { lotId, chipFamily } = event.data ?? {};
      console.log(`[l4:kafka] Wafer lot completed — ${chipFamily} (${lotId}), auto-queuing packaging`);
      try {
        const id = uuidv4();
        await db.query(
          `INSERT INTO package_lots (id, wafer_lot_id, chip_family, package_type, die_count, status)
           VALUES ($1, $2, $3, '3D-stack', 1, 'QUEUED')`,
          [id, lotId ?? uuidv4(), chipFamily ?? "UNKNOWN"]
        );
        console.log(`[l4:kafka] Package lot ${id} queued for wafer lot ${lotId}`);
      } catch (err) {
        console.error("[l4:kafka] Failed to queue package lot:", err);
      }
    },
  });

  console.log("[l4:kafka] Producer ready, subscribed to L3 wafer lot completions");
}

export async function publishPackageLotStarted(lot: {
  id: string;
  waferLotId: string;
  packageType: string;
  dieCount: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L4.PACKAGE_LOT_STARTED,
    messages: [
      {
        key: lot.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L4",
          source: "l4-packaging",
          data: {
            packageLotId: lot.id,
            waferLotId: lot.waferLotId,
            packageType: lot.packageType,
            dieCount: lot.dieCount,
          },
        }),
      },
    ],
  });
}

export async function publishInterposerReady(interposer: {
  id: string;
  packageLotId: string;
  interposerType: string;
  layerCount: number;
  bumpPitchUm: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L4.INTERPOSER_READY,
    messages: [
      {
        key: interposer.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L4",
          source: "l4-packaging",
          data: {
            interposerId: interposer.id,
            packageLotId: interposer.packageLotId,
            interposerType: interposer.interposerType,
            layerCount: interposer.layerCount,
            bumpPitchUm: interposer.bumpPitchUm,
          },
        }),
      },
    ],
  });
}

export async function publishStackBonded(bond: {
  packageLotId: string;
  interposerId: string | null;
  bondCount: number;
  allPass: boolean;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L4.STACK_BONDED,
    messages: [
      {
        key: bond.packageLotId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L4",
          source: "l4-packaging",
          data: {
            packageLotId: bond.packageLotId,
            interposerId: bond.interposerId,
            bondCount: bond.bondCount,
            allPass: bond.allPass,
          },
        }),
      },
    ],
  });
}

export async function publishPackageLotCompleted(lot: {
  id: string;
  waferLotId: string;
  chipFamily: string;
  dieCount: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L4.PACKAGE_LOT_COMPLETED,
    messages: [
      {
        key: lot.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L4",
          source: "l4-packaging",
          data: {
            packageLotId: lot.id,
            waferLotId: lot.waferLotId,
            chipFamily: lot.chipFamily,
            dieCount: lot.dieCount,
          },
        }),
      },
    ],
  });
}
