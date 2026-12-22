// transaction : 
import { NextRequest, NextResponse } from "next/server";
import { BankPayError, processBankOnrampPayment } from "@/lib/bank-pay";

// deduct the amt from the bank acc and enqueue outbox event for wallet credit
export const POST = async (request: NextRequest) => {
    const body = await request.json().catch(() => null);
    const token = body?.token;

    if (!token || typeof token !== "string") {
        return new Response("Token is required", { status: 400 });
    }

    try {
        const result = await processBankOnrampPayment(token);
        return NextResponse.json({
            success: result.success,
            message: result.message,
        });
    } catch (error: any) {
        if (error instanceof BankPayError) {
            return new Response(error.message, { status: error.status });
        }
        console.error("Payment transaction error:", error);
        return new Response("Payment processing failed", { status: 500 });
    }
};
