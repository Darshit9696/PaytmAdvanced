import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@repo/db/client";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { formatZodError, onrampSchema } from "@/lib/schemas";

// User clicks Add Money
        // │
//         ▼
// POST /api/onramp
//         │
//         ▼
// Authenticate user
//         │
//         ▼
// Validate amount
//         │
//         ▼
// Generate UUID token
//         │
//         ▼
// Insert Processing transaction    
//         │
//         ▼
// Return token + redirect URL

export const POST = async (request: NextRequest) => {
    const rateLimitCheck = checkRateLimit(request, rateLimitPresets.financial);
    if (!rateLimitCheck.success && rateLimitCheck.response) {
        return rateLimitCheck.response;
    }

    const session = await getServerSession(authOptions);

    if (!session || !session.user || !session.user.id) {
        return NextResponse.json({ error: "User not authorized" }, { status: 401 });
    }

    if (session.user.role?.toUpperCase() === "MERCHANT") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = onrampSchema.safeParse(body);
    if (!parsed.success) {
        const message = formatZodError(parsed.error);
        return NextResponse.json({ error: message, message }, { status: 400 });
    }

    const { amount } = parsed.data;
    const userId = Number(session.user.id);
    if (!Number.isInteger(userId) || userId <= 0) {
        return NextResponse.json({ error: "Invalid user session" }, { status: 400 });
    }

    const token = crypto.randomUUID();
    const provider = "HDFC";
    try {
        await prisma.onRampTransaction.create({
            data: {
                token,
                amount,
                provider,
                status: "Processing",
                userId,
            }
        });
    }catch(error)
    {
        console.error("On-ramp creation failed:", error);
        return NextResponse.json({
            error : "Error creating transaction",
        }, { status: 500 })
    }

    const bankAppUrl = process.env.BANK_APP_URL || (process.env.NODE_ENV !== "production" ? "http://localhost:3001" : "");
    if (!bankAppUrl) {
        console.error("BANK_APP_URL is not configured");
        return NextResponse.json(
            { error: "Payment gateway URL configuration missing" },
            { status: 500 }
        );
    }

    return NextResponse.json({
        token,
        redirectUrl: `${bankAppUrl.replace(/\/+$/, "")}/pay?token=${token}`
    });

}