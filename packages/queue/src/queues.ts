import { Queue } from "bullmq";
import { connection } from "./connection";

const defaultJobOptions = {
    // If a job throws an error or fails, the queue will retry it up to 5 times
    attempts: 5,

    // Sets how long to wait before retrying a failed job
    backoff: {
        type: "exponential" as const,
        delay: 2000,
    },

    // Keeps the most recent 1,000 completed jobs in Redis
    removeOnComplete: 1000,

    // Keeps all failed jobs in the failed set instead of automatically deleting them.
    removeOnFail: false,
};

export const notificationQueue = new Queue(
    "notifications",
    { 
        connection,
        defaultJobOptions,
    }
);

export const webhookQueue = new Queue(
    "webhooks",
    { 
        connection,
        defaultJobOptions,
    }
);
