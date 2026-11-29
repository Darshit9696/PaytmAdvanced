import { prisma } from "@repo/db/client";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { CheckoutError, executeMerchantCheckout } from "@/lib/checkout";
import { formatZodError, paymentSchema } from "@/lib/schemas";

export const GET = async (request: NextRequest) => {
    const transactionId = request.nextUrl.searchParams.get("transactionId");

    if (!transactionId) {
        return NextResponse.json({
            msg: "Not a valid transaction"
        }, {
            status: 400
        });
    }

    const paymentRequest = await prisma.merchantTransaction.findUnique({
        where: {
            transactionId,
        },
        select: {
            transactionId: true,
            amount: true,
            note: true,
            status: true,
            merchant: {
                select: {
                    businessName: true
                }
            }
        }
    });

    if (!paymentRequest) {
        return NextResponse.json({
            msg: "Transaction not found"
        }, {
            status: 404
        });
    }

    return NextResponse.json(paymentRequest);
};

export const POST = async (request: NextRequest) => {
    // 0. Rate limit check (max 15 checkout payments/min)
    const rateLimitCheck = checkRateLimit(request, rateLimitPresets.financial);
    if (!rateLimitCheck.success && rateLimitCheck.response) {
        return rateLimitCheck.response;
    }

    // 1. Authenticate user session
    const session = await getServerSession(authOptions);

    if (!session || !session.user || !session.user.id) {
        return NextResponse.json(
            { message: "Unauthorized. Please sign in to authorize this payment." },
            { status: 401 }
        );
    }

    if (session.user.role?.toUpperCase() === "MERCHANT") {
        return NextResponse.json(
            { message: "Merchant accounts cannot make personal checkout payments." },
            { status: 403 }
        );
    }

    const userId = Number(session.user.id);
    if (!Number.isInteger(userId) || userId <= 0) {
        return NextResponse.json(
            { message: "Invalid user session" },
            { status: 400 }
        );
    }

    // 2. Parse & validate request body with Zod (expects ONLY transactionId)
    const body = await request.json().catch(() => null);
    const parsed = paymentSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json(
            { message: formatZodError(parsed.error) },
            { status: 400 }
        );
    }

    // 3. Atomic checkout execution (claims PENDING -> SUCCESS first, then moves funds)
    try {
        const completedTransaction = await executeMerchantCheckout({
            transactionId: parsed.data.transactionId,
            userId,
        });

        return NextResponse.json({
            message: "Payment completed successfully",
            transaction: completedTransaction,
        });
    } catch (err: any) {
        if (err instanceof CheckoutError) {
            return NextResponse.json(
                { message: err.message },
                { status: err.status }
            );
        }
        console.error("Payment execution error:", err);
        return NextResponse.json(
            { message: err?.message || "Payment execution failed. Please try again." },
            { status: 500 }
        );
    }
};