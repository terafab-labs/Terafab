import Redis from "ioredis";

export function createRedisClient(): Redis {
  return new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 100, 3000),
  });
}
