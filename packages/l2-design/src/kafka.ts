import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l2-design",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to yield measurements from L3 for DFM feedback loop
  const consumer = kafka.consumer({ groupId: "l2-design" });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.L3.YIELD_MEASUREMENT, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const yieldPct: number = event.data?.yieldPercent ?? 100;
      if (yieldPct < 85) {
        console.warn(
          `[l2:kafka] DFM feedback — yield below threshold: ${yieldPct.toFixed(1)}% on lot ${event.data?.lotId}. Flagging for design review.`
        );
      }
    },
  });

  console.log("[l2:kafka] Producer ready, subscribed to L3 yield measurements");
}

export async function publishTapeoutSubmitted(tapeout: {
  id: string;
  chipFamily: string;
  revision: string;
  processNode: string;
  targetWaferStarts: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L2.TAPEOUT_SUBMITTED,
    messages: [
      {
        key: tapeout.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L2",
          source: "l2-design",
          data: {
            chipFamily: tapeout.chipFamily,
            revision: tapeout.revision,
            processNode: tapeout.processNode,
            targetWaferStarts: tapeout.targetWaferStarts,
          },
        }),
      },
    ],
  });
}
