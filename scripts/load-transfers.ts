import "../tests/test-db-guard";
import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import { prisma, performTransfer } from "../packages/db/src/index";

interface LoadResult {
  success: boolean;
  latencyMs: number;
  errorMessage?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx]!;
}

async function ensureLoadUsers(prefix: string, count: number, initialBalance: number) {
  const users: { id: number; number: string }[] = [];

  for (let i = 1; i <= count; i++) {
    const padded = String(i).padStart(2, "0");
    const phone = `${prefix}${padded}`;
    const email = `load_${prefix}_${padded}@test.local`;

    const user = await prisma.user.upsert({
      where: { number: phone },
      update: { name: `Load User ${prefix}-${padded}` },
      create: {
        number: phone,
        email,
        name: `Load User ${prefix}-${padded}`,
        password: "hashed_test_password",
      },
      select: { id: true, number: true },
    });

    await prisma.wallet.upsert({
      where: { userId: user.id },
      update: { balance: initialBalance },
      create: { userId: user.id, balance: initialBalance },
    });

    users.push(user);
  }

  return users;
}

async function runScenario(
  label: string,
  users: { id: number }[],
  totalTransfers: number
) {
  console.log(`\n🚀 Running Scenario: ${label}`);
  console.log(`   Wallets: ${users.length}, Concurrent transfers: ${totalTransfers}`);

  const walletSumBefore = (
    await prisma.wallet.aggregate({
      where: { userId: { in: users.map((u) => u.id) } },
      _sum: { balance: true },
    })
  )._sum.balance ?? 0;

  const wallStart = performance.now();

  const tasks = Array.from({ length: totalTransfers }, async (_, i): Promise<LoadResult> => {
    const senderIdx = i % users.length;
    const step = 1 + (Math.floor(i / users.length) % (users.length - 1));
    const receiverIdx = (senderIdx + step) % users.length;
    const sender = users[senderIdx]!;
    const receiver = users[receiverIdx]!;

    const t0 = performance.now();
    try {
      await performTransfer({
        senderId: sender.id,
        receiverId: receiver.id,
        amount: 5,
        idempotencyKey: `load_${label.replace(/\s+/g, "_")}_${Date.now()}_${i}_${crypto.randomUUID()}`,
        note: `Load test #${i}`,
        category: "Testing",
      });
      return {
        success: true,
        latencyMs: performance.now() - t0,
      };
    } catch (err: any) {
      const rawMsg = String(err?.message || err || "Unknown error")
        .replace(/\s+/g, " ")
        .trim();
      const errorMessage = err?.code ? `[${err.code}] ${rawMsg}` : rawMsg;
      return {
        success: false,
        latencyMs: performance.now() - t0,
        errorMessage,
      };
    }
  });

  const results = await Promise.all(tasks);
  const wallMs = performance.now() - wallStart;

  const successes = results.filter((r) => r.success);
  const failures = results.filter((r) => !r.success);

  const allLatencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const p50 = percentile(allLatencies, 50);
  const p95 = percentile(allLatencies, 95);
  const p99 = percentile(allLatencies, 99);

  const failureGroups: Record<string, number> = {};
  for (const f of failures) {
    const key = f.errorMessage || "Unknown error";
    failureGroups[key] = (failureGroups[key] || 0) + 1;
  }

  const walletSumAfter = (
    await prisma.wallet.aggregate({
      where: { userId: { in: users.map((u) => u.id) } },
      _sum: { balance: true },
    })
  )._sum.balance ?? 0;

  console.log(`   Wall time:     ${wallMs.toFixed(1)} ms`);
  console.log(`   Succeeded:     ${successes.length} / ${totalTransfers}`);
  console.log(`   Failed:        ${failures.length} / ${totalTransfers}`);
  console.log(`   Latency p50:   ${p50.toFixed(1)} ms`);
  console.log(`   Latency p95:   ${p95.toFixed(1)} ms`);
  console.log(`   Latency p99:   ${p99.toFixed(1)} ms`);
  console.log(`   Wallet drift:  ₹${walletSumAfter - walletSumBefore}`);
  if (failures.length > 0) {
    console.log("   Failures grouped by error message:");
    for (const [msg, count] of Object.entries(failureGroups)) {
      console.log(`     - (${count}x) ${msg}`);
    }
  } else {
    console.log("   Failures grouped by error message: (none)");
  }
}

async function main() {
  console.log("📊 PayPulse Transfer Concurrency & Latency Benchmark");
  console.log("====================================================");

  const twoWallets = await ensureLoadUsers("98880000", 2, 50_000);
  const twentyWallets = await ensureLoadUsers("98881000", 20, 50_000);

  await runScenario("200 concurrent transfers across 2 wallets", twoWallets, 200);
  await runScenario("200 concurrent transfers across 20 wallets", twentyWallets, 200);
}

main()
  .catch((err) => {
    console.error("Load script crashed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
