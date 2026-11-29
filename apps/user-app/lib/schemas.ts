import { z } from "zod";

export const MAX_TRANSACTION_AMOUNT = 1_000_000;

export const positiveRupeeAmountSchema = z
  .number({ message: "Amount must be a number" })
  .int("Amount must be a whole-rupee integer")
  .min(1, "Amount must be at least ₹1")
  .max(MAX_TRANSACTION_AMOUNT, `Amount cannot exceed ₹${MAX_TRANSACTION_AMOUNT.toLocaleString("en-IN")}`);

export const transferSchema = z.object({
  receiverId: z.coerce
    .number({ message: "Recipient ID is required" })
    .int("Recipient ID must be an integer")
    .positive("Invalid recipient ID"),
  amount: positiveRupeeAmountSchema,
  note: z
    .string({ message: "Note must be a string" })
    .trim()
    .max(200, "Note must be at most 200 characters")
    .nullable()
    .optional(),
  category: z
    .string({ message: "Category must be a string" })
    .trim()
    .max(50, "Category must be at most 50 characters")
    .nullable()
    .optional(),
});

export const onrampSchema = z.object({
  amount: positiveRupeeAmountSchema,
});

export const offrampSchema = z.object({
  amount: positiveRupeeAmountSchema,
});

export const paymentSchema = z.object({
  transactionId: z
    .string({ message: "Invalid or missing transaction ID" })
    .trim()
    .min(1, "Transaction ID is required")
    .max(128, "Transaction ID is too long"),
});

export const userSignupSchema = z.object({
  name: z
    .string({ message: "Name must be a string" })
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be at most 100 characters"),
  email: z
    .string({ message: "Email must be a string" })
    .trim()
    .toLowerCase()
    .max(254, "Email is too long")
    .email("Invalid email format"),
  phone: z
    .string({ message: "Phone number must be a string" })
    .trim()
    .regex(/^\d{10}$/, "Phone number must be a valid 10-digit number"),
  password: z
    .string({ message: "Password must be a string" })
    .min(6, "Password must be at least 6 characters long")
    .max(128, "Password must be at most 128 characters"),
});

export function formatZodError(error: z.ZodError): string {
  return error.issues[0]?.message || "Invalid request payload";
}
