import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSecret } from "@/lib/webhook-auth";
import { settleOnrampWebhook } from "@/lib/onramp-webhook";

export const POST = async (request: NextRequest) => {
    // 1. Authenticate webhook caller via shared secret
    const authResult = verifyWebhookSecret(request);
    if (!authResult.isValid) {
        return NextResponse.json(
            { error: authResult.error },
            { status: authResult.statusCode || 401 }
        );
    }

    const body = await request.json().catch(() => null);
    const token = body?.token;

    if (!token || typeof token !== "string") {
        return NextResponse.json(
            { error: "Valid token is required" },
            { status: 400 }
        );
    }

    const result = await settleOnrampWebhook(token);
    return NextResponse.json(result.body, { status: result.status });
};

