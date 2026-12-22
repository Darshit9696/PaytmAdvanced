import "./test-db-guard";
import crypto from "node:crypto";
import { prisma } from "../packages/db/src/index";
import { executeMerchantCheckout } from "../apps/user-app/lib/checkout";

async function main() {
  console.log("🧪 Starting Merchant Checkout Race Condition Test...\n");

  const userPhone = "9999900003";
  const merchantPhone = "9999900004";
  const merchantEmail = "checkout_race_merchant@test.local";

  const INITIAL_USER_BALANCE = 10_000;
  const INITIAL_MERCHANT_BALANCE = 50_000;
  const PAYMENT_AMOUNT = 500;

  // 1. Setup test user with wallet
  const user = await prisma.user.upsert({
    where: { number: userPhone },
    update: {
      name: "Checkout Race User",
      email: "checkout_race_user@test.local",
    },
    create: {
      number: userPhone,
      email: "checkout_race_user@test.local",
      name: "Checkout Race User",
      password: "hashed_test_password",
    },
  });

  await prisma.wallet.upsert({
    where: { userId: user.id },
    update: { balance: INITIAL_USER_BALANCE },
    create: { userId: user.id, balance: INITIAL_USER_BALANCE },
  });

  // 2. Setup test merchant
  const merchant = await prisma.merchant.upsert({
    where: { phone: merchantPhone },
    update: {
      businessName: "Checkout Race Store",
      ownerName: "Race Tester",
      email: merchantEmail,
      balance: INITIAL_MERCHANT_BALANCE,
    },
    create: {
      businessName: "Checkout Race Store",
      ownerName: "Race Tester",
      email: merchantEmail,
      phone: merchantPhone,
      password: "hashed_test_password",
      balance: INITIAL_MERCHANT_BALANCE,
    },
  });

  // Ensure merchant's mirror User exists and clear prior test transactions for clean count assertion
  const existingMerchantUser = await prisma.user.findFirst({
    where: {
      OR: [{ number: merchantPhone }, { email: merchantEmail }],
    },
  });
  if (existingMerchantUser) {
    await prisma.transaction.deleteMany({
      where: {
        senderId: user.id,
        receiverId: existingMerchantUser.id,
      },
    });
  }

  // 3. Create a fresh PENDING MerchantTransaction
  const transactionId = `chk_race_${Date.now()}_${crypto.randomUUID()}`;
  const uniqueNote = `Checkout race test ${transactionId}`;

  await prisma.merchantTransaction.create({
    data: {
      transactionId,
      amount: PAYMENT_AMOUNT,
      merchantId: merchant.id,
      note: uniqueNote,
      status: "PENDING",
    },
  });

  console.log(`📝 Created PENDING MerchantTransaction: ${transactionId} (₹${PAYMENT_AMOUNT})`);

  // 4. Fire 10 parallel checkout requests for the same transactionId
  const PARALLEL_COUNT = 10;
  console.log(`⚡ Firing ${PARALLEL_COUNT} parallel payments for the same transactionId...`);

  const attempts = Array.from({ length: PARALLEL_COUNT }, () =>
    executeMerchantCheckout({
      transactionId,
      userId: user.id,
    })
      .then((res) => ({ ok: true as const, res }))
      .catch((err: any) => ({ ok: false as const, error: err?.message || String(err) }))
  );

  const results = await Promise.all(attempts);
  const successes = results.filter((r) => r.ok);
  const failures = results.filter((r) => !r.ok);

  console.log(`   - Succeeded: ${successes.length}`);
  console.log(`   - Rejected:  ${failures.length}`);

  if (successes.length !== 1) {
    throw new Error(
      `Expected exactly 1 checkout to succeed, but ${successes.length} succeeded.`
    );
  }

  if (failures.length !== PARALLEL_COUNT - 1) {
    throw new Error(
      `Expected ${PARALLEL_COUNT - 1} rejections, got ${failures.length}.`
    );
  }

  // 5. Verify user wallet decreased exactly once
  const updatedWallet = await prisma.wallet.findUnique({
    where: { userId: user.id },
  });
  const expectedUserBalance = INITIAL_USER_BALANCE - PAYMENT_AMOUNT;
  if (!updatedWallet || updatedWallet.balance !== expectedUserBalance) {
    throw new Error(
      `User wallet balance mismatch! Expected ₹${expectedUserBalance}, got ₹${updatedWallet?.balance}`
    );
  }

  // 6. Verify merchant balance increased exactly once
  const updatedMerchant = await prisma.merchant.findUnique({
    where: { id: merchant.id },
  });
  const expectedMerchantBalance = INITIAL_MERCHANT_BALANCE + PAYMENT_AMOUNT;
  if (!updatedMerchant || updatedMerchant.balance !== expectedMerchantBalance) {
    throw new Error(
      `Merchant balance mismatch! Expected ₹${expectedMerchantBalance}, got ₹${updatedMerchant?.balance}`
    );
  }

  // 7. Verify MerchantTransaction status & customerId
  const updatedMerchantTx = await prisma.merchantTransaction.findUnique({
    where: { transactionId },
  });
  if (
    !updatedMerchantTx ||
    updatedMerchantTx.status !== "SUCCESS" ||
    updatedMerchantTx.customerId !== user.id
  ) {
    throw new Error(
      `MerchantTransaction state mismatch: ${JSON.stringify(updatedMerchantTx)}`
    );
  }

  // 8. Verify exactly one Transaction row exists for this checkout
  const merchantUser = await prisma.user.findFirst({
    where: {
      OR: [{ number: merchantPhone }, { email: merchantEmail }],
    },
  });
  if (!merchantUser) {
    throw new Error("Expected merchant mirror user record to exist after checkout");
  }

  const txRows = await prisma.transaction.findMany({
    where: {
      senderId: user.id,
      receiverId: merchantUser.id,
      note: uniqueNote,
    },
  });

  if (txRows.length !== 1) {
    throw new Error(
      `Expected exactly 1 Transaction row for checkout, found ${txRows.length}`
    );
  }

  if (merchantUser.password !== "!") {
    throw new Error(
      `Expected shadow merchant user password to be "!", got "${merchantUser.password}"`
    );
  }

  const outboxRows = await prisma.outBox.findMany({
    where: {
      type: "TRANSFER_COMPLETED",
      payLoad: JSON.stringify({
        transactionId: txRows[0]!.id,
        senderId: user.id,
        receiverId: merchantUser.id,
        amount: PAYMENT_AMOUNT,
      }),
    },
  });

  if (outboxRows.length !== 1) {
    throw new Error(
      `Expected exactly 1 TRANSFER_COMPLETED OutBox row for checkout, found ${outboxRows.length}`
    );
  }

  console.log(`   ✅ User wallet decreased once: ₹${INITIAL_USER_BALANCE} -> ₹${updatedWallet.balance}`);
  console.log(`   ✅ Merchant balance increased once: ₹${INITIAL_MERCHANT_BALANCE} -> ₹${updatedMerchant.balance}`);
  console.log(`   ✅ Exactly 1 Transaction row created (ID: ${txRows[0]!.id}).`);
  console.log(`   ✅ Shadow user password is unusable ("!") and 1 TRANSFER_COMPLETED OutBox row created.\n`);
}

main()
  .catch((e) => {
    console.error("\n❌ Checkout race test failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
