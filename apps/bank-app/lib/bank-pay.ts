import { prisma } from "@repo/db/client";

export class BankPayError extends Error {
  constructor(
    message: string,
    public status: number = 400
  ) {
    super(message);
    this.name = "BankPayError";
  }
}

export interface BankPayResult {
  success: boolean;
  alreadyProcessed?: boolean;
  message: string;
}

/**
 * Settles a bank on-ramp payment atomically.
 * Allowed state transitions: Processing -> Success or Processing -> Failure.
 * On success, atomically debits BankAccount, marks OnRampTransaction Success,
 * and inserts an ONRAMP_SETTLED OutBox event for reliable webhook delivery.
 * On insufficient bank balance, marks OnRampTransaction Failure and records a PAYMENT_FAILED notification.
 */
export async function processBankOnrampPayment(token: string): Promise<BankPayResult> {
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanToken) {
    throw new BankPayError("Token is required", 400);
  }

  const transaction = await prisma.onRampTransaction.findUnique({
    where: {
      token: cleanToken,
    },
    select: {
      amount: true,
      userId: true,
      status: true,
      provider: true,
      user: {
        select: {
          name: true,
          bankAccount: true,
        },
      },
    },
  });

  if (!transaction || !transaction.user || !transaction.user.bankAccount) {
    throw new BankPayError("Transaction not found", 404);
  }

  // Idempotency check: if already Success, skip financial deduction
  if (transaction.status === "Success") {
    return {
      success: true,
      alreadyProcessed: true,
      message: "Payment already processed",
    };
  }

  // Only Processing -> Success or Processing -> Failure transitions are allowed
  if (transaction.status !== "Processing") {
    throw new BankPayError("Transaction is no longer processing", 400);
  }

  const userId = transaction.userId;
  const deductAmount = transaction.amount;

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Atomically claim status from Processing -> Success
      const claim = await tx.onRampTransaction.updateMany({
        where: {
          token: cleanToken,
          status: "Processing",
        },
        data: {
          status: "Success",
        },
      });

      if (claim.count !== 1) {
        throw new Error("TRANSACTION_ALREADY_PROCESSED");
      }

      // 2. Atomically check bank balance and deduct
      const bankUpdate = await tx.bankAccount.updateMany({
        where: {
          userId,
          balance: {
            gte: deductAmount,
          },
        },
        data: {
          balance: {
            decrement: deductAmount,
          },
        },
      });

      if (bankUpdate.count !== 1) {
        throw new Error("INSUFFICIENT_BALANCE");
      }

      // 3. Insert transactional OutBox event in the same commit
      await tx.outBox.create({
        data: {
          type: "ONRAMP_SETTLED",
          payLoad: JSON.stringify({ token: cleanToken }),
        },
      });
    });

    return {
      success: true,
      message: "Payment successful",
    };
  } catch (error: any) {
    if (error?.message === "TRANSACTION_ALREADY_PROCESSED") {
      throw new BankPayError("Transaction has already been processed", 409);
    }

    if (error?.message === "INSUFFICIENT_BALANCE") {
      // The Processing -> Success claim rolled back; transition Processing -> Failure and notify user
      try {
        await prisma.$transaction(async (tx) => {
          const failClaim = await tx.onRampTransaction.updateMany({
            where: {
              token: cleanToken,
              status: "Processing",
            },
            data: {
              status: "Failure",
            },
          });

          if (failClaim.count === 1) {
            await tx.notification.create({
              data: {
                userId,
                eventId: `onramp_failed_${cleanToken}`,
                type: "PAYMENT_FAILED",
                title: "Deposit Failed",
                message: `Deposit of ₹${deductAmount} via ${transaction.provider} failed due to insufficient bank balance.`,
              },
            });
          }
        });
      } catch (failUpdateErr: any) {
        if (failUpdateErr?.code !== "P2002") {
          console.error("Failed to mark OnRampTransaction as Failure:", failUpdateErr);
        }
      }

      throw new BankPayError("Insufficient balance", 400);
    }

    throw error;
  }
}
