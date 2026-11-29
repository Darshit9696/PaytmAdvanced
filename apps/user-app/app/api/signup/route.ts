import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import { prisma } from "@repo/db/client";
import { seedUserData } from "@/lib/seed-user";
import { checkRateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { formatZodError, userSignupSchema } from "@/lib/schemas";

export const POST = async (request: Request) => {
  // 0. Rate limiting check (max 6 signup requests/min)
  const rateLimitCheck = checkRateLimit(request, rateLimitPresets.auth);
  if (!rateLimitCheck.success && rateLimitCheck.response) {
    return rateLimitCheck.response;
  }

  try {
    // 1. Safely parse and validate JSON body with Zod
    const body: unknown = await request.json().catch(() => null);
    const parsed = userSignupSchema.safeParse(body);

    if (!parsed.success) {
      const msg = formatZodError(parsed.error);
      return NextResponse.json({ message: msg, msg }, { status: 400 });
    }

    const {
      name: trimmedName,
      email: normalizedEmail,
      phone: normalizedPhone,
      password,
    } = parsed.data;

    // 6. Check existing user
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { number: normalizedPhone },
          { email: normalizedEmail },
        ],
      },
      select: { id: true, number: true, email: true },
    });

    if (existingUser) {
      const field = existingUser.number === normalizedPhone ? "phone number" : "email";
      return NextResponse.json(
        {
          message: `A user with that ${field} already exists`,
          msg: `A user with that ${field} already exists`,
        },
        { status: 409 },
      );
    }

    // 7. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 8. Generate 12-digit account number (100000000000 - 999999999999)
    const accountNumber = Math.floor(
      100000000000 + Math.random() * 900000000000,
    ).toString();

    // 9. Atomic creation of user, bank account, and wallet
    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name: trimmedName,
          email: normalizedEmail,
          password: hashedPassword,
          number: normalizedPhone,
          bankAccount: {
            create: {
              accountNumber,
              bankName: "HDFC",
              balance: 50_000,
            },
          },
        },
        select: { id: true },
      });

      const wallet = await tx.wallet.create({
            data: {
              userId: createdUser.id,
              balance: 10_000,
            },
            select: { id: true },
          });

          return createdUser;
    });

    // 10. Automatically inject realistic starter demo data
    try {
      await seedUserData(user.id);
    } catch (seedError) {
      console.error("Auto-seeding demo data failed for new user:", seedError);
    }

    return NextResponse.json(
      { message: "Signed up successfully", msg: "Signed up successfully" },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const target = (error.meta?.target as string[]) || [];
      let conflictMsg = "A user with that phone number, email, or account number already exists";
      if (target.includes("number")) {
        conflictMsg = "A user with that phone number already exists";
      } else if (target.includes("email")) {
        conflictMsg = "A user with that email already exists";
      } else if (target.includes("accountNumber")) {
        conflictMsg = "Account number collision occurred. Please try again";
      }

      return NextResponse.json(
        { message: conflictMsg, msg: conflictMsg },
        { status: 409 },
      );
    }

    console.error("Signup failed:", error);

    return NextResponse.json(
      { message: "An error occurred while signing up", msg: "An error occurred while signing up" },
      { status: 500 },
    );
  }
};