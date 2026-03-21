import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { db } from "./db.js";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l6-product",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L5 chip qualified events to track inventory
  const consumer = kafka.consumer({ groupId: "l6-product" });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.L5.CHIP_QUALIFIED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { chipId, chipFamily, grade, teopsScore, powerW } = event.data ?? {};
      if (!chipId) return;
      try {
        await db.query(
          `INSERT INTO qualified_inventory (chip_id, chip_family, grade, teops_score, power_w)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (chip_id) DO NOTHING`,
          [chipId, chipFamily ?? "UNKNOWN", grade ?? "commercial", teopsScore ?? 0, powerW ?? 0]
        );
        console.log(`[l6:kafka] Chip ${chipId} (${chipFamily}) added to qualified inventory`);
      } catch (err) {
        console.error("[l6:kafka] Failed to update inventory:", err);
      }
    },
  });

  console.log("[l6:kafka] Producer ready, subscribed to L5 chip qualified events");
}

export async function publishChipShipped(shipment: {
  id: string;
  chipFamily: string;
  quantity: number;
  destination: string;
  hwVersion: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L6.CHIP_SHIPPED,
    messages: [
      {
        key: shipment.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L6",
          source: "l6-product",
          data: {
            shipmentId: shipment.id,
            chipFamily: shipment.chipFamily,
            quantity: shipment.quantity,
            destination: shipment.destination,
            hwVersion: shipment.hwVersion,
          },
        }),
      },
    ],
  });
}
