import { Kafka, Producer, Consumer, KafkaConfig } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";

let _kafka: Kafka | null = null;

export function getKafka(): Kafka {
  if (!_kafka) {
    const config: KafkaConfig = {
      clientId: process.env.KAFKA_CLIENT_ID ?? "terafab-service",
      brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
      ssl: process.env.KAFKA_SSL === "true",
      sasl:
        process.env.KAFKA_SASL_USERNAME
          ? {
              mechanism: "plain",
              username: process.env.KAFKA_SASL_USERNAME,
              password: process.env.KAFKA_SASL_PASSWORD ?? "",
            }
          : undefined,
    };
    _kafka = new Kafka(config);
  }
  return _kafka;
}

/** Publish a validated event to a Kafka topic */
export async function publish<T extends z.ZodTypeAny>(
  producer: Producer,
  topic: string,
  schema: T,
  payload: Omit<z.infer<T>, "eventId" | "timestamp">
): Promise<void> {
  const event = schema.parse({
    eventId: uuidv4(),
    timestamp: new Date().toISOString(),
    ...payload,
  });

  await producer.send({
    topic,
    messages: [
      {
        key: event.correlationId ?? event.eventId,
        value: JSON.stringify(event),
      },
    ],
  });
}

/** Subscribe to a topic and process validated events */
export async function subscribe<T extends z.ZodTypeAny>(
  consumer: Consumer,
  topic: string,
  schema: T,
  handler: (event: z.infer<T>) => Promise<void>
): Promise<void> {
  await consumer.subscribe({ topic, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      try {
        const raw = JSON.parse(message.value.toString());
        const event = schema.parse(raw);
        await handler(event);
      } catch (err) {
        console.error(`[kafka] Failed to process message on ${topic}:`, err);
      }
    },
  });
}
