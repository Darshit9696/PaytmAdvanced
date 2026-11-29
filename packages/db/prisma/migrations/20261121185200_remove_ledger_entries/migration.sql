-- DropForeignKey
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_transactionId_fkey";

-- DropForeignKey
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_walletId_fkey";

-- DropTable
DROP TABLE "ledger_entries";

-- DropEnum
DROP TYPE "Direction";
