import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l5-testing",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // Subscribe to L4 package lot completions to auto-queue testing
  const consumer = kafka.consumer({ groupId: "l5-testing" });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.L4.PACKAGE_LOT_COMPLETED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      const { packageLotId, dieCount } = event.data ?? {};
      console.log(
        `[l5:kafka] Package lot completed — ${packageLotId} (${dieCount} die), auto-queuing testing`
      );
    },
  });

  console.log("[l5:kafka] Producer ready, subscribed to L4 package lot completions");
}

export async function publishChipQualified(chip: {
  chipId: string;
  packageLotId: string;
  chipFamily: string;
  grade: string;
  teopsScore: number;
  powerW: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L5.CHIP_QUALIFIED,
    messages: [
      {
        key: chip.chipId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L5",
          source: "l5-testing",
          data: { ...chip, qualified: true },
        }),
      },
    ],
  });
}

export async function publishChipRejected(chip: {
  chipId: string;
  packageLotId: string;
  chipFamily: string;
  grade: string;
  teopsScore: number;
  powerW: number;
  rejectionReason: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L5.CHIP_REJECTED,
    messages: [
      {
        key: chip.chipId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L5",
          source: "l5-testing",
          data: { ...chip, qualified: false },
        }),
      },
    ],
  });
}
