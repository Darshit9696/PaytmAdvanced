import { prisma } from "@repo/db/client";

export class CheckoutError extends Error {
  constructor(
    message: string,
    public status: number = 400
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}

export interface CheckoutParams {
  transactionId: string;
  userId: number;
}

export interface CheckoutResult {
  transactionId: string;
  amount: number;
  note: string | null;
  status: string;
  createdAt: Date;
  merchant: {
    businessName: string;
  };
}

/**
 * Executes an atomic merchant checkout payment inside a single database transaction.
 * Claims the PENDING MerchantTransaction first via conditional updateMany, then
 * conditionally debits the user wallet, credits the merchant, and records the Transaction.
 */
export async function executeMerchantCheckout({
  transactionId,
  userId,
}: CheckoutParams): Promise<CheckoutResult> {
  const cleanTxId = transactionId.trim();

  if (!cleanTxId) {
    throw new CheckoutError("Invalid or missing transaction ID", 400);
  }

  if (!Number.isInteger(userId) || userId <= 0) {
    throw new CheckoutError("Invalid user session", 400);
  }

  return prisma.$transaction(async (tx) => {
    // 1. FIRST claim the PENDING request so concurrent requests cannot double-charge
    const claim = await tx.merchantTransaction.updateMany({
      where: {
        transactionId: cleanTxId,
        status: "PENDING",
      },
      data: {
        status: "SUCCESS",
        customerId: userId,
      },
    });

    // if no rows were updated, it means the transaction was already 
    // claimed or completed by another request so throw an error
    if (claim.count !== 1) {
      // Check if the tx exists and what its status is to provide 
      // a more informative error msg
      const existing = await tx.merchantTransaction.findUnique({
        where: { transactionId: cleanTxId },
        select: { status: true },
      });

      if (!existing) {
        throw new CheckoutError("Payment request not found or does not exist.", 404);
      }
      if (existing.status === "SUCCESS") {
        throw new CheckoutError("This payment request has already been completed.", 409);
      }
      throw new CheckoutError(
        `Payment request cannot be processed because its status is ${existing.status}.`,
        400
      );
    }

    // Read the locked transaction and merchant details after successful claim
    const currentTx = await tx.merchantTransaction.findUnique({
      where: { transactionId: cleanTxId },
      include: {
        merchant: true,
      },
    });

    if (!currentTx) {
      throw new CheckoutError("Payment request not found or does not exist.", 404);
    }

    // 2. Conditional debit on the user's wallet (balance >= amount)
    const debit = await tx.wallet.updateMany({
      where: {
        userId,
        balance: {
          gte: currentTx.amount,
        },
      },
      data: {
        balance: {
          decrement: currentTx.amount,
        },
      },
    });

    // if no rows were updated, it means the user does not have 
    // enough balance to cover  the payment, so throw error
    if (debit.count === 0) {
      // Chheck if the user wallet exists to provide a more informative
      // error message by fetching the curr balance and including it in the error message
      const userWallet = await tx.wallet.findUnique({
        where: { userId },
        select: { id: true, balance: true },
      });

      if (!userWallet) {
        throw new CheckoutError("User wallet not found.", 404);
      }
      throw new CheckoutError(
        `Insufficient wallet balance. You have ₹${userWallet.balance}, but ₹${currentTx.amount} is required.`,
        400
      );
    }

    // 3. Credit merchant's balance
    await tx.merchant.update({
      where: { id: currentTx.merchantId },
      data: {
        balance: {
          increment: currentTx.amount,
        },
      },
    });

    // 4. Identify or create corresponding User record representing the merchant
    let merchantUser = await tx.user.findFirst({
      where: {
        OR: [
          { number: currentTx.merchant.phone },
          ...(currentTx.merchant.email ? [{ email: currentTx.merchant.email }] : []),
        ],
      },
    });

    if (!merchantUser) {
      merchantUser = await tx.user.create({
        data: {
          name: currentTx.merchant.businessName,
          number: currentTx.merchant.phone,
          email: currentTx.merchant.email || null,
          password: "!",
        },
      });
    }

    // 5. Create corresponding Transaction record for the paying user's history
    const createdTx = await tx.transaction.create({
      data: {
        senderId: userId,
        receiverId: merchantUser.id,
        amount: currentTx.amount,
        note: currentTx.note || `Payment to ${currentTx.merchant.businessName}`,
      },
    });

    // 6. Enqueue TRANSFER_COMPLETED outbox event in the same transaction
    await tx.outBox.create({
      data: {
        type: "TRANSFER_COMPLETED",
        payLoad: JSON.stringify({
          transactionId: createdTx.id,
          senderId: userId,
          receiverId: merchantUser.id,
          amount: currentTx.amount,
        }),
      },
    });

    return {
      transactionId: currentTx.transactionId,
      amount: currentTx.amount,
      note: currentTx.note,
      status: currentTx.status,
      createdAt: currentTx.createdAt,
      merchant: {
        businessName: currentTx.merchant.businessName,
      },
    };
  });
}
