import Redis from "ioredis";
import { RedisPubSub } from "graphql-redis-subscriptions";

let pubsub: RedisPubSub | null = null;

export const SUBSCRIPTION_CHANNELS = {
  EQUIPMENT_ALERTS: "EQUIPMENT_ALERTS",
  YIELD_UPDATES: "YIELD_UPDATES",
  SPC_VIOLATIONS: "SPC_VIOLATIONS",
  CHIP_QUALIFIED: "CHIP_QUALIFIED",
  FLEET_TELEMETRY: "FLEET_TELEMETRY",
};

export function createPubSub(): RedisPubSub {
  if (pubsub) return pubsub;

  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

  // RedisPubSub requires two connections: one for pub, one for dedicated sub
  const publisherClient = new Redis(redisUrl, {
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 100, 3000),
  });

  const subscriberClient = new Redis(redisUrl, {
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 100, 3000),
  });

  pubsub = new RedisPubSub({
    publisher: publisherClient,
    subscriber: subscriberClient,
  });

  return pubsub;
}

export function getPubSub(): RedisPubSub {
  if (!pubsub) {
    throw new Error("PubSub not initialized. Call createPubSub() first.");
  }
  return pubsub;
}

export async function closePubSub(): Promise<void> {
  if (pubsub) {
    await pubsub.close();
    pubsub = null;
  }
}
