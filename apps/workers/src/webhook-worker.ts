import { Worker, type Job } from "bullmq";
import { connection } from "@repo/queue";

export interface OnrampWebhookJobData {
  eventId?: string;
  token: string;
}

export async function processOnrampWebhookJob(job: Job<OnrampWebhookJobData>) {
  const webhookUrl =
    process.env.USER_APP_WEBHOOK_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3000/api/webhook" : "");

  if (!webhookUrl) {
    throw new Error("USER_APP_WEBHOOK_URL is not configured");
  }

  const webhookSecret = process.env.BANK_WEBHOOK_SECRET;
  if (!webhookSecret || !webhookSecret.trim()) {
    throw new Error("BANK_WEBHOOK_SECRET is not configured");
  }

  const token = job.data?.token;
  if (!token || typeof token !== "string") {
    throw new Error(`Invalid webhook job payload: missing token (jobId=${job.id})`);
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-webhook-secret": webhookSecret,
    },
    body: JSON.stringify({ token }),
  });

  if (!response.ok) {
    const responseBody = await response.text().catch(() => "");
    throw new Error(
      `Webhook POST to ${webhookUrl} failed with status ${response.status}: ${responseBody}`
    );
  }
}

export function createWebhookWorker() {
  const worker = new Worker<OnrampWebhookJobData>(
    "webhooks",
    processOnrampWebhookJob,
    { connection }
  );

  worker.on("completed", (job) => {
    console.log(`Webhook job ${job.id} done`);
  });

  worker.on("failed", (job, err) => {
    console.error(
      `Webhook job ${job?.id} failed (attempt ${job?.attemptsMade ?? 0}):`,
      err
    );
  });

  return worker;
}

const worker =
  process.env.DISABLE_WORKER_AUTOSTART === "true" ? null : createWebhookWorker();

export default worker;
