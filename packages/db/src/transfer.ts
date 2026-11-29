import { prisma } from "./index";
import type { Transaction } from "@prisma/client";

export class TransferError extends Error {
  constructor(
    message: string,
    public status: number = 400
  ) {
    super(message);
    this.name = "TransferError";
  }
}

export interface TransferParams {
  senderId: number;
  receiverId: number;
  amount: number;
  idempotencyKey: string;
  note?: string | null;
  category?: string | null;
}

export interface TransferResult {
  success: boolean;
  transaction: Transaction;
  isDuplicate?: boolean;
}

/**
 * Executes an atomic, idempotent peer-to-peer wallet transfer.
 * 
 * Invariants maintained:
 * 1. Strict row lock ordering by user ID (sId < rId) to eliminate deadlocks.
 * 2. Atomic conditional decrement (balance: { gte: amount }) to prevent overdrafts.
 * 3. Fast-path and P2002 race handling for idempotency keys.
 * 4. Atomic outbox event generation.
 */
export async function performTransfer(params: TransferParams): Promise<TransferResult> {
  const sId = Number(params.senderId);
  const rId = Number(params.receiverId);
  const amount = Number(params.amount);
  const key = params.idempotencyKey ? String(params.idempotencyKey).trim() : "";

  // 1. Basic validation
  if (!sId || !rId || !Number.isFinite(sId) || !Number.isFinite(rId)) {
    throw new TransferError("Invalid sender or receiver ID", 400);
  }

  if (sId === rId) {
    throw new TransferError("Sender and receiver cannot be the same user", 400);
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TransferError("Invalid amount", 400);
  }

  if (!key) {
    throw new TransferError("Idempotency-Key required", 400);
  }

  // 2. Fast-path: Check if this idempotency key was already completed
  const existingTransaction = await prisma.transaction.findUnique({
    where: {
      senderId_idempotencyKey: {
        senderId: sId,
        idempotencyKey: key,
      },
    },
  });

  // If an existing transaction is found, verify that the details match. If they do, return it as a duplicate; if not, throw an error.
  if (existingTransaction) {
    // if the existing transaction has different details, throw an error 
    if (existingTransaction.receiverId !== rId || Number(existingTransaction.amount) !== amount) {
      throw new TransferError("Duplicate transfer detected, but with different details", 422);
    }
    return {
      success: true,
      transaction: existingTransaction,
      isDuplicate: true,
    };
  }

  // 3. Execute atomic transfer inside interactive transaction
  try {
    const transaction = await prisma.$transaction(
      async (tx) => {
        // Lock wallets in consistent ID order to eliminate any deadlock cycle
        const debit = () =>
          tx.wallet.updateMany({
            where: {
              userId: sId,
              balance: { gte: amount },
            },
            data: {
              balance: { decrement: amount },
            },
          });

        const credit = () =>
          tx.wallet.updateMany({
            where: {
              userId: rId,
            },
            data: {
              balance: { increment: amount },
            },
          });

        let debitRes, creditRes;
        if (sId < rId) {
          debitRes = await debit();
          creditRes = await credit();
        } else {
          creditRes = await credit();
          debitRes = await debit();
        }

        if (debitRes.count === 0) {
          const senderWallet = await tx.wallet.findUnique({
            where: { userId: sId },
            select: { id: true },
          });
          if (!senderWallet) {
            throw new TransferError("Wallet not found", 404);
          }
          throw new TransferError("Insufficient balance for the sender", 400);
        }

        if (creditRes.count === 0) {
          throw new TransferError("Receiver wallet not found or could not be credited", 404);
        }

        // Insert the transaction record (protected by unique constraint on [senderId, idempotencyKey])
        const txn = await tx.transaction.create({
          data: {
            senderId: sId,
            receiverId: rId,
            amount,
            note: params.note || null,
            category: params.category || null,
            idempotencyKey: key,
          },
        });

        // Insert transactional outbox event
        await tx.outBox.create({
          data: {
            type: "TRANSFER_COMPLETED",
            payLoad: JSON.stringify({
              transactionId: txn.id,
              senderId: sId,
              receiverId: rId,
              amount,
            }),
          },
        });

        return txn;
      },
      {
        maxWait: 180000,
        timeout: 180000,
      }
    );

    return {
      success: true,
      transaction,
    };
  } catch (error: any) {
    // 5. Handle unique-constraint (P2002) race condition when parallel requests share the same idempotency key
    if (error.code === "P2002") {
      for (let attempt = 0; attempt < 5; attempt++) {
        const existing = await prisma.transaction.findUnique({
          where: {
            senderId_idempotencyKey: {
              senderId: sId,
              idempotencyKey: key,
            },
          },
        });

        if (existing) {
          if (existing.receiverId !== rId || Number(existing.amount) !== amount) {
            throw new TransferError("Duplicate transfer detected, but with different details", 422);
          }
          return {
            success: true,
            transaction: existing,
            isDuplicate: true,
          };
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    }

    throw error;
  }
}
