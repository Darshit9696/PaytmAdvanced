import { prisma } from "@repo/db/client";

export interface OnrampWebhookResult {
  status: number;
  body: {
    success?: boolean;
    message?: string;
    error?: string;
  };
}

/**
 * Idempotently credits the user's wallet for a settled OnRampTransaction.
 * Protected by unique constraint on Notification(eventId, userId).
 */
export async function settleOnrampWebhook(token: string): Promise<OnrampWebhookResult> {
  if (!token || typeof token !== "string") {
    return {
      status: 400,
      body: { error: "Valid token is required" },
    };
  }

  const transaction = await prisma.onRampTransaction.findUnique({
    where: { token },
  });

  // if there is a 
  if (!transaction || transaction.status !== "Success") {
    return {
      status: 400,
      body: { error: "Payment not completed" },
    };
  }

  const eventId = `onramp_${token}`;
  const existingNotification = await prisma.notification.findUnique({
    where: {
      eventId_userId: {
        eventId,
        userId: transaction.userId,
      },
    },
  });

  if (existingNotification) {
    return {
      status: 200,
      body: {
        success: true,
        message: "Deposit already processed",
      },
    };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.notification.create({
        data: {
          userId: transaction.userId,
          eventId,
          type: "TRANSFER_RECEIVED",
          title: "Deposit Successful",
          message: `Deposit of ₹${transaction.amount} completed via ${transaction.provider}.`,
        },
      });

      await tx.wallet.update({
        where: {
          userId: transaction.userId,
        },
        data: {
          balance: {
            increment: transaction.amount,
          },
        },
      });
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      return {
        status: 200,
        body: {
          success: true,
          message: "Deposit already processed",
        },
      };
    }
    console.error("Wallet deposit credit failed:", err);
    return {
      status: 500,
      body: { error: "Failed to credit wallet" },
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      message: "Wallet credited successfully",
    },
  };
}
