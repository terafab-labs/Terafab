import { Kafka, Producer } from "kafkajs";
import { TOPICS } from "@tcl/shared";
import { v4 as uuidv4 } from "uuid";
import { db } from "./db.js";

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
      const data = event.data ?? {};
      const yieldPct: number = data.yieldPercent ?? 100;
      const defectMap: Record<string, number> = data.defectMap ?? {};
      const diePerWafer: number = data.diePerWafer ?? 100;

      const dfmScore = computeDfmScore(yieldPct, defectMap, diePerWafer);

      // Update the most recent active design revision's DFM score when it worsens
      const { rows } = await db.query(
        `UPDATE design_revisions
         SET dfm_score = $1
         WHERE id = (
           SELECT dr.id FROM design_revisions dr
           JOIN tapeouts t ON t.chip_family = dr.chip_family AND t.revision = dr.revision
           WHERE t.status = 'ACTIVE'
           ORDER BY dr.created_at DESC
           LIMIT 1
         ) AND (dfm_score IS NULL OR dfm_score > $1)
         RETURNING id, chip_family, revision, dfm_score`,
        [dfmScore]
      );

      if (rows[0]) {
        console.log(
          `[l2:kafka] DFM score updated — ${rows[0].chip_family} rev ${rows[0].revision}: ${dfmScore.toFixed(1)} (yield ${yieldPct.toFixed(1)}%)`
        );
        await publishDfmFeedback({
          chipFamily: rows[0].chip_family,
          revision: rows[0].revision,
          dfmScore,
          lotId: data.lotId,
          yieldPercent: yieldPct,
        });
      } else if (yieldPct < 85) {
        console.warn(
          `[l2:kafka] DFM feedback — yield below threshold: ${yieldPct.toFixed(1)}% on lot ${data.lotId}`
        );
      }
    },
  });

  console.log("[l2:kafka] Producer ready, subscribed to L3 yield measurements");
}

/**
 * Compute a 0–100 DFM score from yield data and defect map.
 * - Yield contributes 70% of the score (direct proxy for process compatibility).
 * - Defect density contributes 30% (spatial clustering indicates layout hot-spots).
 */
function computeDfmScore(
  yieldPct: number,
  defectMap: Record<string, number>,
  diePerWafer: number
): number {
  const yieldComponent = (yieldPct / 100) * 70;
  const totalDefects = Object.values(defectMap).reduce((a, b) => a + b, 0);
  const defectDensity = diePerWafer > 0 ? totalDefects / diePerWafer : 0;
  // 0 defects/die → 30 pts; 1+ defect/die → 0 pts (linear decay)
  const defectComponent = Math.max(0, 30 * (1 - Math.min(defectDensity, 1)));
  return Math.round((yieldComponent + defectComponent) * 10) / 10;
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

export async function publishPdkUpdated(pdk: {
  id: string;
  version: string;
  processNode: string;
  changelog: string | null;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L2.PDK_UPDATED,
    messages: [
      {
        key: pdk.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L2",
          source: "l2-design",
          data: {
            version: pdk.version,
            processNode: pdk.processNode,
            changelog: pdk.changelog,
          },
        }),
      },
    ],
  });
}

export async function publishSimulationResult(sim: {
  id: string;
  chipFamily: string;
  revision: string;
  tool: string;
  simType: string;
  powerW: number | null;
  frequencyGhz: number | null;
  passed: boolean;
  metrics: Record<string, unknown>;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L2.SIMULATION_RESULT,
    messages: [
      {
        key: sim.id,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L2",
          source: "l2-design",
          data: sim,
        }),
      },
    ],
  });
}

export async function publishDfmFeedback(feedback: {
  chipFamily: string;
  revision: string;
  dfmScore: number;
  lotId: string;
  yieldPercent: number;
}): Promise<void> {
  await producer.send({
    topic: TOPICS.L2.DFM_FEEDBACK,
    messages: [
      {
        key: feedback.lotId,
        value: JSON.stringify({
          eventId: uuidv4(),
          timestamp: new Date().toISOString(),
          layer: "L2",
          source: "l2-design",
          data: feedback,
        }),
      },
    ],
  });
}
