import crypto from "crypto";
import { authOptions } from "@/lib/auth";
import { prisma } from "@repo/db/client";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { formatZodError, merchantTransactionSchema } from "@/lib/schemas";

export const POST = async (request: NextRequest) => {
    // 0. Rate limiting check (max 30 dynamic QR payment requests/min)
    const rateLimitCheck = checkRateLimit(request, rateLimitPresets.paymentRequest);
    if (!rateLimitCheck.success && rateLimitCheck.response) {
        return rateLimitCheck.response;
    }

    // 1. Require a valid merchant session
    const session = await getServerSession(authOptions);
    if (!session || !session.user) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role?.toUpperCase() !== "MERCHANT") {
        return NextResponse.json(
            { message: "Forbidden: Merchant session required" },
            { status: 403 }
        );
    }

    const merchantId = Number(session.user.merchantId || session.user.id);
    if (!Number.isInteger(merchantId) || merchantId <= 0) {
        return NextResponse.json({ message: "Invalid merchant session" }, { status: 401 });
    }

    // 2. Validate request body with Zod
    const body = await request.json().catch(() => null);
    const parsed = merchantTransactionSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json(
            { message: formatZodError(parsed.error) },
            { status: 400 }
        );
    }

    const { amount, description } = parsed.data;
    const transactionId = crypto.randomUUID();

    const transaction = await prisma.merchantTransaction.create({
        data: {
            transactionId,
            amount,
            note: description || null,
            merchantId,
        },
    });

    if (!transaction) {
        return NextResponse.json(
            { message: "Something went wrong", msg: "SOMETHING WENT WRONG" },
            { status: 500 }
        );
    }

    return NextResponse.json({
        transactionId,
    });
};