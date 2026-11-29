import { authOptions } from "@/lib/auth";
import { performTransfer, TransferError } from "@repo/db/client";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";

export const POST = async (request: Request) => {
    // 0. Rate limiting check (max 15 transfers/min per IP/user)
    const rateLimitCheck = checkRateLimit(request, rateLimitPresets.financial);
    if (!rateLimitCheck.success && rateLimitCheck.response) {
        return rateLimitCheck.response;
    }

    const session = await getServerSession(authOptions);

    if (!session || !session.user || session.user.role === "merchant") {
        return NextResponse.json(
            { message: "Merchants cannot perform personal user wallet transfers" },
            { status: 403 }
        );
    }

    const senderId = session.user?.id;
    const body = await request.json().catch(() => ({}));
    const key = request.headers.get("Idempotency-Key");

    if (!key) {
        return NextResponse.json({ message: "Idempotency-Key required" }, { status: 400 });
    }

    try {
        const result = await performTransfer({
            senderId: Number(senderId),
            receiverId: Number(body.receiverId),
            amount: Number(body.amount),
            idempotencyKey: key,
            note: body.note,
            category: body.category,
        });

        return NextResponse.json({
            message: "Transfer successful",
            transaction: result.transaction,
        });
    } catch (e: any) {
        if (e instanceof TransferError) {
            return NextResponse.json(
                { message: e.message },
                { status: e.status }
            );
        }

        console.error("Transfer error:", e);
        return NextResponse.json(
            { message: "Transaction failed" },
            { status: 500 }
        );
    }
};
