import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { prisma } from "../packages/db/src/index";
import { processBankOnrampPayment } from "../apps/bank-app/lib/bank-pay";
import { settleOnrampWebhook } from "../apps/user-app/lib/onramp-webhook";

function loadRootEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadRootEnvIfPresent();
process.env.DISABLE_WORKER_AUTOSTART = "true";
process.env.BANK_WEBHOOK_SECRET =
  process.env.BANK_WEBHOOK_SECRET || "test-bank-webhook-secret";

async function main() {
  console.log("🧪 Starting On-Ramp Outbox, Webhook Retry & State Machine Test...\n");

  const { publishOutboxEvent } = await import("../apps/workers/src/outbox-relay");
  const { createWebhookWorker } = await import("../apps/workers/src/webhook-worker");
  const { webhookQueue, notificationQueue, connection } = await import(
    "../packages/queue/src/index"
  );

  const testPhone = "9999900005";
  const testEmail = "onramp_retry_test@test.local";
  const INITIAL_WALLET = 10_000;
  const INITIAL_BANK = 50_000;
  const DEPOSIT_AMOUNT = 500;

  let server: http.Server | null = null;
  let worker: ReturnType<typeof createWebhookWorker> | null = null;
  let createdJobId: string | null = null;

  try {
    // 1. Setup test user, wallet, and bank account
    const user = await prisma.user.upsert({
      where: { number: testPhone },
      update: {
        name: "OnRamp Retry Test User",
        email: testEmail,
      },
      create: {
        number: testPhone,
        email: testEmail,
        name: "OnRamp Retry Test User",
        password: "hashed_test_password",
      },
    });

    await prisma.wallet.upsert({
      where: { userId: user.id },
      update: { balance: INITIAL_WALLET },
      create: { userId: user.id, balance: INITIAL_WALLET },
    });

    await prisma.bankAccount.upsert({
      where: { userId: user.id },
      update: { balance: INITIAL_BANK, bankName: "HDFC" },
      create: {
        userId: user.id,
        accountNumber: `ACC${Date.now()}`,
        balance: INITIAL_BANK,
        bankName: "HDFC",
      },
    });

    // ------------------------------------------------------------------------
    // PART A: State machine gap — Insufficient bank balance => Failure + Notification
    // ------------------------------------------------------------------------
    console.log("🔒 [Part A] Testing insufficient bank balance transition (Processing -> Failure)...");
    const failToken = `onramp_fail_${Date.now()}_${crypto.randomUUID()}`;
    await prisma.onRampTransaction.create({
      data: {
        token: failToken,
        amount: 999_999,
        provider: "HDFC",
        status: "Processing",
        userId: user.id,
      },
    });

    let insufficientErr: any = null;
    try {
      await processBankOnrampPayment(failToken);
    } catch (err) {
      insufficientErr = err;
    }

    if (!insufficientErr || !String(insufficientErr.message).includes("Insufficient balance")) {
      throw new Error(`Expected Insufficient balance error, got: ${insufficientErr?.message}`);
    }

    const failedTx = await prisma.onRampTransaction.findUnique({
      where: { token: failToken },
    });
    if (!failedTx || failedTx.status !== "Failure") {
      throw new Error(`Expected OnRampTransaction status Failure, got ${failedTx?.status}`);
    }

    const failNotif = await prisma.notification.findUnique({
      where: {
        eventId_userId: {
          eventId: `onramp_failed_${failToken}`,
          userId: user.id,
        },
      },
    });
    if (!failNotif || failNotif.type !== "PAYMENT_FAILED") {
      throw new Error(`Expected PAYMENT_FAILED notification, got ${JSON.stringify(failNotif)}`);
    }

    // Verify Failure -> Success/Failure is disallowed
    let transitionBlocked = false;
    try {
      await processBankOnrampPayment(failToken);
    } catch {
      transitionBlocked = true;
    }
    if (!transitionBlocked) {
      throw new Error("Expected failed OnRampTransaction to reject further transitions");
    }

    console.log("   ✅ Insufficient balance moved status Processing -> Failure.");
    console.log("   ✅ PAYMENT_FAILED notification recorded and further transitions blocked.\n");

    // ------------------------------------------------------------------------
    // PART B: Outbox + BullMQ retry (2 failures, 3rd attempt succeeds) + Idempotency
    // ------------------------------------------------------------------------
    console.log("⚡ [Part B] Testing On-Ramp Outbox + BullMQ exponential retry...");
    const okToken = `onramp_ok_${Date.now()}_${crypto.randomUUID()}`;

    await prisma.onRampTransaction.create({
      data: {
        token: okToken,
        amount: DEPOSIT_AMOUNT,
        provider: "HDFC",
        status: "Processing",
        userId: user.id,
      },
    });

    // Step 1: Bank settles atomically (no direct HTTP webhook call)
    const payResult = await processBankOnrampPayment(okToken);
    if (!payResult.success) {
      throw new Error(`Expected bank pay to succeed, got ${JSON.stringify(payResult)}`);
    }

    const bankAfterPay = await prisma.bankAccount.findUnique({
      where: { userId: user.id },
    });
    if (!bankAfterPay || bankAfterPay.balance !== INITIAL_BANK - DEPOSIT_AMOUNT) {
      throw new Error(
        `Bank balance mismatch: expected ${INITIAL_BANK - DEPOSIT_AMOUNT}, got ${bankAfterPay?.balance}`
      );
    }

    const outboxEvent = await prisma.outBox.findFirst({
      where: {
        type: "ONRAMP_SETTLED",
        payLoad: JSON.stringify({ token: okToken }),
      },
    });
    if (!outboxEvent || outboxEvent.publishedAt !== null) {
      throw new Error(`Expected unpublished ONRAMP_SETTLED outbox event, got ${JSON.stringify(outboxEvent)}`);
    }
    createdJobId = outboxEvent.id;

    // Step 2: Start mock webhook server that fails attempts 1 & 2 and succeeds on attempt 3
    let webhookAttempts = 0;
    server = http.createServer((req, res) => {
      if (req.method !== "POST" || req.url !== "/api/webhook") {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }

      let rawBody = "";
      req.on("data", (chunk) => {
        rawBody += chunk;
      });
      req.on("end", async () => {
        try {
          if (req.headers["x-webhook-secret"] !== process.env.BANK_WEBHOOK_SECRET) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid secret" }));
            return;
          }

          webhookAttempts += 1;
          const parsed = JSON.parse(rawBody || "{}");
          console.log(`   📡 Webhook attempt #${webhookAttempts} received for token ${parsed.token}`);

          if (webhookAttempts <= 2) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: `Simulated failure #${webhookAttempts}` }));
            return;
          }

          const settlement = await settleOnrampWebhook(parsed.token);
          res.writeHead(settlement.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(settlement.body));
        } catch (err: any) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err?.message || "Server error" }));
        }
      });
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to bind mock webhook HTTP server");
    }
    process.env.USER_APP_WEBHOOK_URL = `http://127.0.0.1:${address.port}/api/webhook`;

    // Step 3: Start BullMQ webhook worker and publish the outbox event via outbox-relay logic
    worker = createWebhookWorker();

    const completedPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Timed out waiting for BullMQ webhook retry job completion"));
      }, 30_000);

      worker!.on("completed", (job) => {
        if (job.id === outboxEvent.id) {
          clearTimeout(timeout);
          resolve();
        }
      });

      worker!.on("failed", (job, err) => {
        if (job?.id === outboxEvent.id && (job.attemptsMade ?? 0) >= 5) {
          clearTimeout(timeout);
          reject(err);
        }
      });
    });

    const published = await publishOutboxEvent(outboxEvent);
    if (!published) {
      throw new Error("Failed to publish ONRAMP_SETTLED outbox event");
    }

    await completedPromise;

    if (webhookAttempts !== 3) {
      throw new Error(`Expected exactly 3 webhook attempts (2 failures + 1 success), got ${webhookAttempts}`);
    }

    // Step 4: Verify wallet credited once + test duplicate webhook call idempotency
    const walletAfterAttempt3 = await prisma.wallet.findUnique({
      where: { userId: user.id },
    });
    const expectedWalletBalance = INITIAL_WALLET + DEPOSIT_AMOUNT;
    if (!walletAfterAttempt3 || walletAfterAttempt3.balance !== expectedWalletBalance) {
      throw new Error(
        `Wallet balance mismatch after retry success: expected ₹${expectedWalletBalance}, got ₹${walletAfterAttempt3?.balance}`
      );
    }

    // Simulate a duplicate webhook delivery (4th call)
    const duplicateRes = await settleOnrampWebhook(okToken);
    if (duplicateRes.status !== 200 || !duplicateRes.body.success) {
      throw new Error(`Expected idempotent 200 on duplicate webhook, got ${JSON.stringify(duplicateRes)}`);
    }

    const walletAfterDuplicate = await prisma.wallet.findUnique({
      where: { userId: user.id },
    });
    if (!walletAfterDuplicate || walletAfterDuplicate.balance !== expectedWalletBalance) {
      throw new Error(
        `Wallet credited more than once on duplicate webhook! Expected ₹${expectedWalletBalance}, got ₹${walletAfterDuplicate?.balance}`
      );
    }

    console.log(`   ✅ Webhook failed twice and succeeded on attempt #3 via BullMQ backoff.`);
    console.log(`   ✅ Wallet credited exactly once: ₹${INITIAL_WALLET} -> ₹${walletAfterDuplicate.balance}.`);
    console.log("   ✅ Duplicate webhook delivery remained idempotent.\n");
  } finally {
    if (createdJobId) {
      try {
        const job = await webhookQueue.getJob(createdJobId);
        await job?.remove();
      } catch {
        // ignore cleanup errors
      }
    }
    if (worker) {
      await worker.close().catch(() => {});
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await webhookQueue.close().catch(() => {});
    await notificationQueue.close().catch(() => {});
    await connection.quit().catch(() => {});
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("\n❌ On-ramp retry test failed:", err);
  process.exit(1);
});
