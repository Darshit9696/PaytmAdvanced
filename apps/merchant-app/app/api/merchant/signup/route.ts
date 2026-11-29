import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { prisma } from "@repo/db/client";
import { seedMerchantData } from "@/lib/seed-merchant";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { formatZodError, merchantSignupSchema } from "@/lib/schemas";

export const POST = async (request: Request) => {
  // 0. Rate limiting check (max 6 merchant registrations/min)
  const rateLimitCheck = checkRateLimit(request, rateLimitPresets.auth);
  if (!rateLimitCheck.success && rateLimitCheck.response) {
    return rateLimitCheck.response;
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = merchantSignupSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { message: formatZodError(parsed.error) },
        { status: 400 }
      );
    }

    const {
      businessName,
      ownerName,
      email: emailClean,
      phone: phoneClean,
      password,
    } = parsed.data;

    // 5. Check if email already exists
    const existingEmail = await prisma.merchant.findUnique({
      where: { email: emailClean },
    });

    if (existingEmail) {
      return NextResponse.json(
        { message: "A merchant with this email already exists" },
        { status: 400 }
      );
    }

    // 6. Check if phone already exists
    const existingPhone = await prisma.merchant.findUnique({
      where: { phone: phoneClean },
    });

    if (existingPhone) {
      return NextResponse.json(
        { message: "A merchant with this phone number already exists" },
        { status: 400 }
      );
    }

    // 7. Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 8. Create the merchant
    const merchant = await prisma.merchant.create({
      data: {
        businessName: businessName.trim(),
        ownerName: ownerName.trim(),
        email: emailClean,
        phone: phoneClean,
        password: hashedPassword,
        authType: "CREDENTIALS",
        balance: 25000,
      },
    });

    // 9. Auto-inject demo checkout transactions & starter revenue
    try {
      await seedMerchantData(merchant.id);
    } catch (seedErr) {
      console.error("Auto-seeding demo data failed for new merchant:", seedErr);
    }

    return NextResponse.json(
      {
        message: "Merchant account created successfully",
        merchant: {
          id: merchant.id,
          businessName: merchant.businessName,
          ownerName: merchant.ownerName,
          email: merchant.email,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Merchant Signup Error:", error);
    return NextResponse.json(
      {
        message: "An error occurred during merchant signup",
        error: error.message || "Internal server error",
      },
      { status: 500 }
    );
  }
};
