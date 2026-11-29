import "./test-db-guard";
import { prisma, performTransfer } from "../packages/db/src/index";
import crypto from "node:crypto";

async function main() {
  console.log("🧪 Starting Concurrency, Idempotency & Zero-Drift Test Suite...\n");

  // 1. Setup or fetch two test users with wallets
  let user1 = await prisma.user.findFirst({
    where: { number: "9999900001" },
    include: { wallet: true },
  });
  if (!user1) {
    user1 = await prisma.user.create({
      data: {
        number: "9999900001",
        email: "concurrency_user1@test.local",
        name: "Concurrency Test User 1",
        password: "hashed_test_password",
        wallet: {
          create: {
            balance: 50000,
          },
        },
      },
      include: { wallet: true },
    });
  } else if (!user1.wallet) {
    await prisma.wallet.create({
      data: { userId: user1.id, balance: 50000 },
    });
  } else {
    await prisma.wallet.update({
      where: { id: user1.wallet.id },
      data: { balance: 50000 },
    });
  }

  let user2 = await prisma.user.findFirst({
    where: { number: "9999900002" },
    include: { wallet: true },
  });
  if (!user2) {
    user2 = await prisma.user.create({
      data: {
        number: "9999900002",
        email: "concurrency_user2@test.local",
        name: "Concurrency Test User 2",
        password: "hashed_test_password",
        wallet: {
          create: {
            balance: 50000,
          },
        },
      },
      include: { wallet: true },
    });
  } else if (!user2.wallet) {
    await prisma.wallet.create({
      data: { userId: user2.id, balance: 50000 },
    });
  } else {
    await prisma.wallet.update({
      where: { id: user2.wallet.id },
      data: { balance: 50000 },
    });
  }

  console.log(`👤 User 1 (ID: ${user1.id}) & User 2 (ID: ${user2.id}) prepared with ₹50,000 each.`);

  // --------------------------------------------------------------------------
  // TEST PART 1: 10 Parallel Requests with the SAME Idempotency Key (Race Check)
  // --------------------------------------------------------------------------
  console.log("\n🔒 [Test 1] Firing 10 concurrent requests with the SAME idempotency key...");
  const raceIdempotencyKey = `idemp_race_${Date.now()}_${crypto.randomUUID()}`;
  const raceTransferAmount = 100;

  const w1BeforeRace = (await prisma.wallet.findUnique({ where: { userId: user1.id } }))!.balance;
  const w2BeforeRace = (await prisma.wallet.findUnique({ where: { userId: user2.id } }))!.balance;

  const racePromises = Array.from({ length: 10 }, () =>
    performTransfer({
      senderId: user1.id,
      receiverId: user2.id,
      amount: raceTransferAmount,
      idempotencyKey: raceIdempotencyKey,
      note: "Parallel idempotency race test",
      category: "Testing",
    })
  );

  const raceResults = await Promise.all(racePromises);
  const raceTxIds = new Set(raceResults.map((r) => r.transaction.id));

  // Assert: all 10 calls returned the exact same transaction
  if (raceTxIds.size !== 1) {
    throw new Error(
      `Idempotency race failed! Expected exactly 1 distinct transaction ID across 10 calls, got ${raceTxIds.size} (${Array.from(raceTxIds).join(", ")})`
    );
  }

  // Assert: exactly one transaction row exists in the database
  const matchingTxRows = await prisma.transaction.findMany({
    where: {
      senderId: user1.id,
      idempotencyKey: raceIdempotencyKey,
    },
  });

  if (matchingTxRows.length !== 1) {
    throw new Error(
      `Idempotency DB assertion failed! Expected exactly 1 database row for key "${raceIdempotencyKey}", found ${matchingTxRows.length}`
    );
  }

  // Assert: money moved exactly once
  const w1AfterRace = (await prisma.wallet.findUnique({ where: { userId: user1.id } }))!.balance;
  const w2AfterRace = (await prisma.wallet.findUnique({ where: { userId: user2.id } }))!.balance;

  if (w1AfterRace !== w1BeforeRace - raceTransferAmount) {
    throw new Error(
      `Sender balance drift during idempotency race! Expected ${w1BeforeRace - raceTransferAmount}, got ${w1AfterRace}`
    );
  }
  if (w2AfterRace !== w2BeforeRace + raceTransferAmount) {
    throw new Error(
      `Receiver balance drift during idempotency race! Expected ${w2BeforeRace + raceTransferAmount}, got ${w2AfterRace}`
    );
  }

  console.log("   ✅ 10 parallel requests fired with the same key.");
  console.log(`   ✅ Exactly 1 database transaction row created (ID: ${matchingTxRows[0]!.id}).`);
  console.log(`   ✅ Money moved exactly once (₹${raceTransferAmount}). P2002 race handled cleanly.\n`);

  // --------------------------------------------------------------------------
  // TEST PART 2: 200 Parallel Transfers Under High Concurrency
  // --------------------------------------------------------------------------
  console.log("⚡ [Test 2] Executing 200 parallel concurrent transfers between wallets...");

  // Snapshot starting balances before the 200 transfers
  const w1Start = (await prisma.wallet.findUnique({ where: { userId: user1.id } }))!.balance;
  const w2Start = (await prisma.wallet.findUnique({ where: { userId: user2.id } }))!.balance;

  const preTotalAggregate = await prisma.wallet.aggregate({
    _sum: { balance: true },
  });
  const sumBefore = preTotalAggregate._sum.balance ?? 0;

  console.log(`   💰 User 1 starting balance: ₹${w1Start}`);
  console.log(`   💰 User 2 starting balance: ₹${w2Start}`);
  console.log(`   💰 Total wallet balance sum across DB before: ₹${sumBefore}`);

  const CONCURRENT_TRANSFERS = 200;
  const transferPromises = Array.from({ length: CONCURRENT_TRANSFERS }, (_, i) => {
    const [sender, receiver] = i % 2 === 0 ? [user1, user2] : [user2, user1];
    const amount = 5;
    const key = `concurrency_par_${Date.now()}_${i}_${crypto.randomUUID()}`;

    return performTransfer({
      senderId: sender.id,
      receiverId: receiver.id,
      amount,
      idempotencyKey: key,
      note: `Parallel transfer #${i}`,
      category: "Testing",
    })
      .then((res) => ({
        index: i,
        success: true as const,
        senderId: sender.id,
        receiverId: receiver.id,
        amount,
        res,
      }))
      .catch((err: any) => ({
        index: i,
        success: false as const,
        senderId: sender.id,
        receiverId: receiver.id,
        amount,
        error: err?.message || String(err),
      }));
  });

  const results = await Promise.all(transferPromises);

  const succeededTransfers = results.filter((r) => r.success);
  const rejectedTransfers = results.filter((r) => !r.success);

  const succeeded = succeededTransfers.length;
  const rejected = rejectedTransfers.length;

  console.log(`\n📊 Parallel Execution Results:`);
  console.log(`   - Total attempts: ${results.length}`);
  console.log(`   - Succeeded:      ${succeeded}`);
  console.log(`   - Rejected:       ${rejected}`);

  // 1. Print failures grouped by error message and fail if any failure is not "Insufficient balance"
  const failureGroups: Record<string, number> = {};
  for (const failure of rejectedTransfers) {
    const msg = failure.error;
    failureGroups[msg] = (failureGroups[msg] || 0) + 1;
  }

  if (rejected > 0) {
    console.log("\n❌ Failures grouped by error message:", failureGroups);
    for (const msg of Object.keys(failureGroups)) {
      if (!msg.toLowerCase().includes("insufficient balance")) {
        throw new Error(
          `TEST FAILED: Unexpected error encountered during concurrency test: "${msg}". Only "Insufficient balance" is permitted.`
        );
      }
    }
  } else {
    console.log("   ✅ Zero failures encountered across all 200 parallel transfers!");
  }

  // 2. Assert succeeded + rejected == 200
  if (succeeded + rejected !== 200) {
    throw new Error(`Assertion failed: succeeded (${succeeded}) + rejected (${rejected}) !== 200`);
  }
  console.log("   ✅ Succeeded + rejected == 200 asserted.");

  // 3. Assert no wallet balance < 0
  const allWallets = await prisma.wallet.findMany({
    select: { id: true, userId: true, balance: true },
  });
  const negativeWallets = allWallets.filter((w) => w.balance < 0);
  if (negativeWallets.length > 0) {
    throw new Error(
      `CRITICAL INVARIANT VIOLATION: Wallets with negative balance found: ${JSON.stringify(negativeWallets)}`
    );
  }
  console.log("   ✅ No wallet balance < 0 asserted (all wallets strictly non-negative).");

  // 4. Calculate expected balances based on successful transfers
  let u1Sent = 0;
  let u1Received = 0;
  let u2Sent = 0;
  let u2Received = 0;

  for (const item of succeededTransfers) {
    if (item.senderId === user1.id) {
      u1Sent += item.amount;
      u2Received += item.amount;
    } else if (item.senderId === user2.id) {
      u2Sent += item.amount;
      u1Received += item.amount;
    }
  }

  const u1Expected = w1Start - u1Sent + u1Received;
  const u2Expected = w2Start - u2Sent + u2Received;

  const w1Final = (await prisma.wallet.findUnique({ where: { userId: user1.id } }))!.balance;
  const w2Final = (await prisma.wallet.findUnique({ where: { userId: user2.id } }))!.balance;

  console.log(`\n💰 Final Balance Audit:`);
  console.log(`   User 1: Start=₹${w1Start}, Sent=₹${u1Sent}, Received=₹${u1Received} => Expected=₹${u1Expected}, Actual=₹${w1Final}`);
  console.log(`   User 2: Start=₹${w2Start}, Sent=₹${u2Sent}, Received=₹${u2Received} => Expected=₹${u2Expected}, Actual=₹${w2Final}`);

  if (w1Final !== u1Expected) {
    throw new Error(
      `User 1 final balance mismatch! Expected ${u1Expected}, got ${w1Final} (diff ${w1Final - u1Expected})`
    );
  }
  if (w2Final !== u2Expected) {
    throw new Error(
      `User 2 final balance mismatch! Expected ${u2Expected}, got ${w2Final} (diff ${w2Final - u2Expected})`
    );
  }
  console.log("   ✅ Each wallet's final balance equals start minus sent plus received for all successful transfers.");

  // 5. Assert total balance drift across all wallets is ZERO
  const postTotalAggregate = await prisma.wallet.aggregate({
    _sum: { balance: true },
  });
  const sumAfter = postTotalAggregate._sum.balance ?? 0;
  const drift = sumAfter - sumBefore;

  console.log(`\n--- CONCURRENCY INVARIANT DRIFT AUDIT ---`);
  console.log(`Total wallet balance BEFORE: ₹${sumBefore}`);
  console.log(`Total wallet balance AFTER:  ₹${sumAfter}`);
  console.log(`Calculated Balance Drift:    ₹${drift}`);

  if (drift !== 0) {
    throw new Error(`CRITICAL INVARIANT VIOLATION: Balance drift detected! Drift = ${drift}`);
  }
  console.log("✅ Zero drift verified across all wallets.\n");
}

main()
  .catch((e) => {
    console.error("\n❌ Test suite failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
