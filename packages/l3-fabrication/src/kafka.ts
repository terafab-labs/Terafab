import { Kafka, Producer, Consumer } from "kafkajs";
import { TOPICS, WaferLotEvent, YieldMeasurementEvent, SpcViolationEvent } from "@tcl/shared";
import { db } from "./db.js";
import { v4 as uuidv4 } from "uuid";

let producer: Producer;

export async function initKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: "tcl-l3-fabrication",
    brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  });

  producer = kafka.producer();
  await producer.connect();

  // ── Inbound: listen for tapeout submissions from L2 ─────────────────────
  const consumer: Consumer = kafka.consumer({ groupId: "l3-fabrication" });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.L2.TAPEOUT_SUBMITTED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event = JSON.parse(message.value.toString());
      console.log(`[l3:kafka] Tapeout received — ${event.data.chipFamily} rev ${event.data.revision}`);
      // Auto-queue wafer lots based on tapeout target
      await db.query(
        `INSERT INTO wafer_lots (id, chip_family, revision, wafer_count, process_node, chamber_id, status)
         VALUES ($1, $2, $3, $4, $5, 'TBD', 'QUEUED')`,
        [uuidv4(), event.data.chipFamily, event.data.revision, event.data.targetWaferStarts, event.data.processNode]
      );
    },
  });

  console.log("[l3:kafka] Producer and consumer ready");
}

export async function publishWaferLotStarted(lot: {
  id: string; chipFamily: string; revision: string;
  waferCount: number; processNode: string; chamberId: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L3.WAFER_LOT_STARTED,
    messages: [{
      key: lot.id,
      value: JSON.stringify({
        eventId: uuidv4(),
        timestamp: new Date().toISOString(),
        layer: "L3",
        source: "l3-fabrication",
        data: lot,
      }),
    }],
  });
}

export async function publishWaferLotCompleted(lot: {
  id: string; chipFamily: string; waferCount: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L3.WAFER_LOT_COMPLETED,
    messages: [{
      key: lot.id,
      value: JSON.stringify({
        eventId: uuidv4(),
        timestamp: new Date().toISOString(),
        layer: "L3",
        source: "l3-fabrication",
        data: lot,
      }),
    }],
  });
}

export async function publishYieldMeasurement(measurement: {
  lotId: string; waferIndex: number; yieldPercent: number;
  diePerWafer: number; goodDie: number;
}): Promise<void> {
  // If yield drops below threshold, downstream layers (L4, L5) can react
  await producer.send({
    topic: TOPICS.L3.YIELD_MEASUREMENT,
    messages: [{
      key: measurement.lotId,
      value: JSON.stringify({
        eventId: uuidv4(),
        timestamp: new Date().toISOString(),
        layer: "L3",
        source: "l3-fabrication",
        data: measurement,
      }),
    }],
  });
}

export async function publishSpcViolation(violation: {
  lotId: string; processStep: string; parameter: string;
  value: number; ucl: number; lcl: number; rule: string;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L3.SPC_VIOLATION,
    messages: [{
      key: violation.lotId,
      value: JSON.stringify({
        eventId: uuidv4(),
        timestamp: new Date().toISOString(),
        layer: "L3",
        source: "l3-fabrication",
        data: violation,
      }),
    }],
  });
}
