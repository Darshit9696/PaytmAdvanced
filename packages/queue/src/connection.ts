import IORedis from "ioredis";

const redisUrl = process.env.REDIS_URL;

if (!redisUrl) {
    throw new Error("REDIS_URL environment variable is missing");
}

// BullMQ requires a persistent Redis connection 
// (TCP, not REST) to store queues, job states, retries, and locks.
export const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
});
