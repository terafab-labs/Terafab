import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l1-infrastructure",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Publish equipment heartbeat every 30 seconds
  setInterval(async () => {
    try {
      await producer.send({
        topic: TOPICS.L1.EQUIPMENT_STATUS,
        messages: [
          {
            key: "heartbeat",
            value: JSON.stringify({
              eventId: uuidv4(),
              timestamp: new Date().toISOString(),
              layer: "L1",
              source: "l1-infrastructure",
              data: {
                type: "heartbeat",
                cleanroomCount: 12,
                totalPowerMW: 850,
                criticalAlerts: 0,
                onlineEquipment: 48,
              },
            }),
          },
        ],
      });
      console.log("[l1:kafka] Equipment heartbeat published");
    } catch (err) {
      console.error("[l1:kafka] Heartbeat publish failed:", err);
    }
  }, 30_000);

  console.log("[l1:kafka] Producer ready, heartbeat scheduled every 30s");
}

export async function publishEquipmentAlert(alert: {
  equipmentId: string;
  severity: string;
  code: string;
  message: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L1.EQUIPMENT_ALERT,
    messages: [
      {
        key: alert.equipmentId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L1",
          source: "l1-infrastructure",
          data: alert,
        }),
      },
    ],
  });
}
