import { Consumer } from "kafkajs";
import {
  EquipmentAlertEvent,
  YieldMeasurementEvent,
  SpcViolationEvent,
  ChipQualificationEvent,
  FleetTelemetryEvent,
} from "@tcl/shared/src/events";
import { getKafka } from "@tcl/shared/src/kafka";
import { subscribe } from "@tcl/shared/src/kafka";
import { TOPICS } from "@tcl/shared/src/topics";
import { getPubSub, SUBSCRIPTION_CHANNELS } from "./pubsub";

let consumer: Consumer | null = null;

async function initConsumer(): Promise<Consumer> {
  if (consumer) return consumer;

  const kafka = getKafka();
  consumer = kafka.consumer({
    groupId: `tcl-gateway-subscriptions-${Date.now()}`,
    allowAutoTopicCreation: false,
  });

  await consumer.connect();
  return consumer;
}

export async function startSubscriptionBridge(): Promise<void> {
  try {
    const kafka = getKafka();
    const pubsub = getPubSub();
    const c = await initConsumer();

    console.log("[subscriptions] Starting Kafka → Redis subscription bridge");

    // 1. Equipment Alerts (L1)
    subscribe(c, TOPICS.L1.EQUIPMENT_ALERT, EquipmentAlertEvent, async (event) => {
      const severity = event.data.severity.toUpperCase();
      await pubsub.publish(SUBSCRIPTION_CHANNELS.EQUIPMENT_ALERTS, {
        equipmentId: event.data.equipmentId,
        severity,
        code: event.data.code,
        message: event.data.message,
      });
    }).catch((err) =>
      console.error(`[subscriptions] Failed to subscribe to equipment alerts:`, err)
    );

    // 2. Yield Measurements (L3)
    subscribe(c, TOPICS.L3.YIELD_MEASUREMENT, YieldMeasurementEvent, async (event) => {
      await pubsub.publish(SUBSCRIPTION_CHANNELS.YIELD_UPDATES, {
        lotId: event.data.lotId,
        waferIndex: event.data.waferIndex,
        yieldPercent: event.data.yieldPercent,
        diePerWafer: event.data.diePerWafer,
        goodDie: event.data.goodDie,
      });
    }).catch((err) =>
      console.error(`[subscriptions] Failed to subscribe to yield measurements:`, err)
    );

    // 3. SPC Violations (L3)
    subscribe(c, TOPICS.L3.SPC_VIOLATION, SpcViolationEvent, async (event) => {
      await pubsub.publish(SUBSCRIPTION_CHANNELS.SPC_VIOLATIONS, {
        lotId: event.data.lotId,
        processStep: event.data.processStep,
        parameter: event.data.parameter,
        value: event.data.value,
        ucl: event.data.ucl,
        lcl: event.data.lcl,
        rule: event.data.rule,
      });
    }).catch((err) =>
      console.error(`[subscriptions] Failed to subscribe to SPC violations:`, err)
    );

    // 4. Chip Qualified (L5)
    subscribe(
      c,
      TOPICS.L5.CHIP_QUALIFIED,
      ChipQualificationEvent,
      async (event) => {
        await pubsub.publish(SUBSCRIPTION_CHANNELS.CHIP_QUALIFIED, {
          chipId: event.data.chipId,
          packageLotId: event.data.packageLotId,
          chipFamily: event.data.chipFamily,
          grade: event.data.grade,
          teopsScore: event.data.teopsScore,
          powerW: event.data.powerW,
          qualified: event.data.qualified,
          rejectionReason: event.data.rejectionReason,
        });
      }
    ).catch((err) =>
      console.error(`[subscriptions] Failed to subscribe to chip qualified:`, err)
    );

    // 5. Fleet Telemetry (L6)
    subscribe(c, TOPICS.L6.FLEET_TELEMETRY, FleetTelemetryEvent, async (event) => {
      await pubsub.publish(SUBSCRIPTION_CHANNELS.FLEET_TELEMETRY, {
        vehicleId: event.data.vehicleId,
        chipId: event.data.chipId,
        chipFamily: event.data.chipFamily,
        inferenceLatencyMs: event.data.inferenceLatencyMs,
        powerW: event.data.powerW,
        thermalThrottling: event.data.thermalThrottling,
      });
    }).catch((err) =>
      console.error(`[subscriptions] Failed to subscribe to fleet telemetry:`, err)
    );

    console.log("[subscriptions] Bridge started successfully");
  } catch (err) {
    console.error("[subscriptions] Failed to start bridge:", err);
    throw err;
  }
}

export async function closeSubscriptionBridge(): Promise<void> {
  if (consumer) {
    await consumer.disconnect();
    consumer = null;
  }
}
