import "dotenv/config";
import { PrismaClient, OnRampStatus } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

const SEEDED_TRANSACTIONS = [
  { amount: 350, note: "Campus cafeteria lunch split", category: "Food" },
  { amount: 180, note: "Cold coffee & brownies", category: "Food" },
  { amount: 450, note: "Uber ride to station", category: "Travel" },
  { amount: 1499, note: "Wireless earbuds accessory", category: "Shopping" },
  { amount: 650, note: "Weekend movie tickets - IMAX", category: "Entertainment" },
  { amount: 500, note: "Monthly metro card recharge", category: "Travel" },
  { amount: 1200, note: "University books & study pack", category: "Shopping" },
  { amount: 750, note: "Arcade gaming pass chip-in", category: "Entertainment" },
  { amount: 2500, note: "Project collaboration stipend", category: "Shopping" },
  { amount: 750, note: "Returned lunch split share", category: "Food" },
  { amount: 1200, note: "Concert ticket reimbursement", category: "Entertainment" },
  { amount: 1800, note: "Freelance design gig settlement", category: "Shopping" },
  { amount: 850, note: "Dinner at BBQ Nation", category: "Food" },
  { amount: 2000, note: "Festival celebration reimbursement", category: "Entertainment" },
  { amount: 1100, note: "Sneakers chip-in split", category: "Shopping" },
  { amount: 1500, note: "Past semester group project share", category: "Education" },
];

async function main() {
  console.log(`Mode: ${apply ? "APPLY (deleting matched rows)" : "DRY-RUN (no changes)"}`);

  const txWhere = { OR: SEEDED_TRANSACTIONS };
  const onRampWhere = {
    amount: 10000,
    provider: "HDFC NetBanking",
    status: OnRampStatus.Success,
  };
  const notificationWhere = {
    OR: [
      { title: "Welcome Bonus Credited" },
      {
        AND: [
          { title: "Payment Received" },
          { message: { startsWith: "You have successfully received ₹2,500 from " } },
        ],
      },
      {
        AND: [
          { title: "Transfer Successful" },
          { message: { startsWith: "You have successfully sent ₹350 to " } },
          { message: { endsWith: " for lunch split." } },
        ],
      },
    ],
  };
  const merchantTxWhere = {
    transactionId: { startsWith: "TXN-DEMO-" },
  };
  const dummyPartnerWhere = {
    email: "rahul@paypulse.demo",
    password: "$2b$10$demoHashedPasswordDummyString1234567890",
  };

  const [txCount, onRampCount, notifCount, merchantTxCount, dummyPartnerCount] =
    await Promise.all([
      prisma.transaction.count({ where: txWhere }),
      prisma.onRampTransaction.count({ where: onRampWhere }),
      prisma.notification.count({ where: notificationWhere }),
      prisma.merchantTransaction.count({ where: merchantTxWhere }),
      prisma.user.count({ where: dummyPartnerWhere }),
    ]);

  console.log({
    seededTransactions: txCount,
    seededOnRampTransactions: onRampCount,
    seededNotifications: notifCount,
    seededMerchantTransactions: merchantTxCount,
    dummyPartnerUsers: dummyPartnerCount,
  });

  if (!apply) {
    console.log("Dry-run complete. Pass --apply to delete these rows.");
    return;
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const txs = await tx.transaction.deleteMany({ where: txWhere });
    const onRamps = await tx.onRampTransaction.deleteMany({ where: onRampWhere });
    const notifs = await tx.notification.deleteMany({ where: notificationWhere });
    const merchantTxs = await tx.merchantTransaction.deleteMany({ where: merchantTxWhere });
    return {
      transactions: txs.count,
      onRampTransactions: onRamps.count,
      notifications: notifs.count,
      merchantTransactions: merchantTxs.count,
    };
  });

  console.log("Deleted:", deleted);
}

main()
  .catch((err) => {
    console.error("Cleanup failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
