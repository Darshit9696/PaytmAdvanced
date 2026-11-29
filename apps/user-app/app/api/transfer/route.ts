import { authOptions } from "@/lib/auth";
import { performTransfer, TransferError } from "@repo/db/client";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { formatZodError, transferSchema } from "@/lib/schemas";

export const POST = async (request: Request) => {
    // 0. Rate limiting check (max 15 transfers/min per IP/user)
    const rateLimitCheck = checkRateLimit(request, rateLimitPresets.financial);
    if (!rateLimitCheck.success && rateLimitCheck.response) {
        return rateLimitCheck.response;
    }

    const session = await getServerSession(authOptions);

    if (!session || !session.user || !session.user.id) {
        return NextResponse.json(
            { message: "Unauthorized" },
            { status: 401 }
        );
    }

    if (session.user.role?.toUpperCase() === "MERCHANT") {
        return NextResponse.json(
            { message: "Merchants cannot perform personal user wallet transfers" },
            { status: 403 }
        );
    }

    const senderId = Number(session.user.id);
    if (!Number.isInteger(senderId) || senderId <= 0) {
        return NextResponse.json(
            { message: "Invalid user session" },
            { status: 400 }
        );
    }

    const key = request.headers.get("Idempotency-Key");
    if (!key || !key.trim() || key.trim().length > 128) {
        return NextResponse.json({ message: "Idempotency-Key required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json(
            { message: formatZodError(parsed.error) },
            { status: 400 }
        );
    }

    try {
        const result = await performTransfer({
            senderId,
            receiverId: parsed.data.receiverId,
            amount: parsed.data.amount,
            idempotencyKey: key.trim(),
            note: parsed.data.note ?? null,
            category: parsed.data.category ?? null,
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
