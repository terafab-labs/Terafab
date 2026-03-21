import { Kafka, Producer, Consumer, KafkaConfig } from "kafkajs";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import {
  tracer,
  extractTraceContext,
  injectTraceContext,
  recordSpanError,
} from "./tracing.js";
import { context as otelContext } from "@opentelemetry/api";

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

  const span = tracer().startSpan("kafka.publish", {
    attributes: {
      "messaging.system": "kafka",
      "messaging.destination": topic,
      "messaging.message_id": event.eventId,
      "messaging.operation": "publish",
      "correlation_id": event.correlationId ?? event.eventId,
    },
  });

  try {
    // Inject trace context into headers
    const headers: Record<string, Buffer | string> = {};
    const traceHeaders: Record<string, string> = {};
    injectTraceContext(traceHeaders);

    Object.entries(traceHeaders).forEach(([key, value]) => {
      headers[key] = Buffer.from(value, "utf-8");
    });

    await producer.send({
      topic,
      messages: [
        {
          key: event.correlationId ?? event.eventId,
          value: JSON.stringify(event),
          headers,
        },
      ],
    });

    span.end();
  } catch (err) {
    recordSpanError(span, err as Error);
    throw err;
  }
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

        // Extract trace context from message headers (with safe decoding)
        const headerRecord: Record<string, string | string[] | undefined> = {};
        if (message.headers) {
          Object.entries(message.headers).forEach(([key, value]) => {
            try {
              if (value instanceof Buffer) {
                headerRecord[key] = value.toString("utf-8");
              } else if (typeof value === "string") {
                headerRecord[key] = value;
              }
            } catch (err) {
              console.warn(
                `[kafka] Failed to decode header '${key}':`,
                err
              );
            }
          });
        }

        const extractedContext = extractTraceContext(headerRecord);

        // Run handler in the extracted context
        await otelContext.with(extractedContext, async () => {
          const span = tracer().startSpan("kafka.consume", {
            attributes: {
              "messaging.system": "kafka",
              "messaging.destination": topic,
              "messaging.message_id": event.eventId,
              "messaging.operation": "receive",
              "correlation_id": event.correlationId ?? event.eventId,
            },
          });

          try {
            await handler(event);
            span.end();
          } catch (err) {
            recordSpanError(span, err as Error);
            throw err;
          }
        });
      } catch (err) {
        console.error(`[kafka] Failed to process message on ${topic}:`, err);
      }
    },
  });
}
