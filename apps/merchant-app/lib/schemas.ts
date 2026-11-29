import { z } from "zod";

export const MAX_TRANSACTION_AMOUNT = 1_000_000;

export const merchantTransactionSchema = z.object({
  amount: z
    .number({ message: "Amount must be a number" })
    .int("Amount must be a whole-rupee integer")
    .min(1, "Amount must be at least ₹1")
    .max(MAX_TRANSACTION_AMOUNT, `Amount cannot exceed ₹${MAX_TRANSACTION_AMOUNT.toLocaleString("en-IN")}`),
  description: z
    .string({ message: "Description must be a string" })
    .trim()
    .max(200, "Description must be at most 200 characters")
    .nullable()
    .optional(),
});

export const merchantSignupSchema = z
  .object({
    businessName: z
      .string({ message: "Business name must be a string" })
      .trim()
      .min(1, "Business name is required")
      .max(120, "Business name must be at most 120 characters"),
    ownerName: z
      .string({ message: "Owner name must be a string" })
      .trim()
      .min(1, "Owner name is required")
      .max(100, "Owner name must be at most 100 characters"),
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
    confirmPassword: z
      .string({ message: "Confirm password must be a string" })
      .max(128, "Confirm password is too long")
      .optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined || data.password === data.confirmPassword,
    {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    }
  );

export function formatZodError(error: z.ZodError): string {
  return error.issues[0]?.message || "Invalid request payload";
}
