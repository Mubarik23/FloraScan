import { ObjectId } from "mongodb";
import { z } from "zod";

export const isEmail = (s) => typeof s === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export const cleanStr = (v, max = 200) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

export const toObjectId = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

// Common weak passwords to reject
const COMMON_PASSWORDS = new Set([
  "password", "password1", "password123", "12345678", "123456789", "1234567890",
  "qwerty123", "qwertyuiop", "admin123", "letmein1", "welcome1", "iloveyou",
  "abc12345", "11111111", "00000000", "monkey123", "dragon12", "sunshine",
  "princess", "football", "baseball", "florascan", "florascan123", "test1234"
]);

export function isCommonPassword(pw) {
  return COMMON_PASSWORDS.has(String(pw).toLowerCase());
}

/**
 * Recursively strips MongoDB $-operators and dotted keys to prevent NoSQL injection.
 */
export function sanitizeMongo(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeMongo);
  }
  if (value !== null && typeof value === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("$") || k.includes(".")) continue;
      clean[k] = sanitizeMongo(v);
    }
    return clean;
  }
  return value;
}

const emailSchema = z
  .string({ required_error: "Email is required" })
  .trim()
  .toLowerCase()
  .max(120, "Email is too long")
  .email("Enter a valid email address");

const strongPasswordSchema = z
  .string({ required_error: "Password is required" })
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .refine((pw) => !isCommonPassword(pw), "Please choose a less common password");

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60, "Name is too long"),
  email: emailSchema,
  password: strongPasswordSchema,
  turnstileToken: z.string().max(4096).optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});

export const verifyEmailSchema = z.object({
  email: emailSchema,
  otp: z
    .string()
    .trim()
    .transform((s) => s.replace(/\s+/g, ""))
    .refine((s) => /^\d{6}$/.test(s), "Enter the 6-digit verification code"),
});

export const emailOnlySchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(32, "Invalid reset token").max(256),
  password: strongPasswordSchema,
});

/**
 * Parses JSON request body, sanitizes Mongo operators, and validates with Zod.
 */
export async function parseBody(c, schema) {
  let raw;
  try {
    raw = await c.req.json();
  } catch {
    return { error: "Invalid JSON request body" };
  }
  const sanitized = sanitizeMongo(raw);
  const parsed = schema.safeParse(sanitized);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return { error: firstIssue?.message || "Invalid input" };
  }
  return { data: parsed.data };
}
