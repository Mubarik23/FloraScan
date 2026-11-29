import { Hono } from "hono";
import { sign } from "hono/jwt";
import { setCookie, getCookie, deleteCookie } from "hono/cookie";
import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";
import {
  parseBody,
  signupSchema,
  loginSchema,
  verifyEmailSchema,
  emailOnlySchema,
  resetPasswordSchema,
} from "../validate.js";
import { requireAuth, rateLimit, getClientIp } from "../middleware.js";

const auth = new Hono();

const BCRYPT_COST = 12;
const ACCESS_TOKEN_TTL_SEC = 15 * 60; // 15 minutes
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_OTP_ATTEMPTS = 5;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

const emailKeyFn = async (c) => {
  const b = await c.req.raw.clone().json().catch(() => ({}));
  return typeof b.email === "string" ? b.email.trim().toLowerCase().slice(0, 120) : "";
};

const authRateLimit = rateLimit({
  prefix: "auth",
  max: 5,
  windowMs: 15 * 60 * 1000,
  keyFn: emailKeyFn,
});

function isHttpsOrProd(c) {
  const proto = c.req.header("x-forwarded-proto") || "";
  return (
    c.env?.NODE_ENV === "production" ||
    c.req.url.startsWith("https://") ||
    proto === "https"
  );
}

function randomHex(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateOtp() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function makeAccessToken(user, secret) {
  return sign(
    {
      sub: user._id.toString(),
      email: user.email,
      type: "access",
      exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SEC,
    },
    secret,
    "HS256"
  );
}

function setAuthCookies(c, accessToken, refreshToken) {
  const secure = isHttpsOrProd(c);
  const csrfToken = randomHex(24);

  setCookie(c, "access_token", accessToken, {
    httpOnly: true,
    secure,
    sameSite: "Strict",
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SEC,
  });

  setCookie(c, "refresh_token", refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "Strict",
    path: "/api/auth",
    maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
  });

  setCookie(c, "csrf_token", csrfToken, {
    httpOnly: false,
    secure,
    sameSite: "Strict",
    path: "/",
    maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
  });

  return csrfToken;
}

function clearAuthCookies(c) {
  const secure = isHttpsOrProd(c);
  deleteCookie(c, "access_token", { path: "/", secure, sameSite: "Strict" });
  deleteCookie(c, "refresh_token", { path: "/api/auth", secure, sameSite: "Strict" });
  deleteCookie(c, "csrf_token", { path: "/", secure, sameSite: "Strict" });
}

async function createSessionAndIssueTokens(c, user) {
  const db = c.get("db");
  const refreshToken = randomHex(32);
  const tokenHash = await sha256(refreshToken);
  const now = new Date();

  await db.collection("sessions").insertOne({
    userId: user._id,
    tokenHash,
    expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
    createdAt: now,
  });

  const accessToken = await makeAccessToken(user, c.env.JWT_SECRET);
  const csrfToken = setAuthCookies(c, accessToken, refreshToken);
  return { accessToken, csrfToken };
}

async function verifyTurnstile(c, token) {
  const secret = c.env?.TURNSTILE_SECRET_KEY;
  if (!secret) {
    // Allow local dev without Turnstile secret unless in production
    if (c.env?.NODE_ENV === "production") {
      return { ok: false, error: "CAPTCHA verification is not configured" };
    }
    return { ok: true };
  }

  if (!token) {
    return { ok: false, error: "Please complete the CAPTCHA challenge" };
  }

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: getClientIp(c),
      }),
    });
    const data = await res.json();
    if (!data.success) {
      return { ok: false, error: "CAPTCHA verification failed. Please try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not verify CAPTCHA. Please try again." };
  }
}

async function sendEmail(env, { to, subject, html, devLog }) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM || "FloraScan <onboarding@resend.dev>";

  if (!apiKey || apiKey.includes("your-resend-api-key")) {
    if (env.NODE_ENV !== "production") {
      console.log(devLog);
    }
    return { sent: false };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });

  if (!res.ok) {
    console.error("Email provider error:", res.status);
    throw new Error("Could not send email. Please try again later.");
  }
  return { sent: true };
}

// Issue CSRF token cookie for SPA bootstrap
auth.get("/csrf", (c) => {
  const existing = getCookie(c, "csrf_token");
  const token = existing || randomHex(24);
  if (!existing) {
    setCookie(c, "csrf_token", token, {
      httpOnly: false,
      secure: isHttpsOrProd(c),
      sameSite: "Strict",
      path: "/",
      maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
    });
  }
  return c.json({ csrfToken: token });
});

auth.post("/signup", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, signupSchema);
  if (error) return c.json({ error }, 400);

  const captcha = await verifyTurnstile(c, data.turnstileToken);
  if (!captcha.ok) return c.json({ error: captcha.error }, 400);

  const { name, email, password } = data;
  const users = c.get("db").collection("users");
  const existing = await users.findOne({ email });

  if (existing && existing.emailVerified !== false) {
    return c.json({ error: "This email is already registered" }, 409);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const otp = generateOtp();
  const otpHash = await sha256(`${email}:${otp}`);
  const now = new Date();
  const otpExpiresAt = new Date(now.getTime() + OTP_TTL_MS);

  if (existing && existing.emailVerified === false) {
    await users.updateOne(
      { _id: existing._id },
      {
        $set: {
          name,
          passwordHash,
          otpHash,
          otpExpiresAt,
          otpSentAt: now,
          otpAttempts: 0,
        },
      }
    );
  } else {
    await users.insertOne({
      name,
      email,
      passwordHash,
      emailVerified: false,
      otpHash,
      otpExpiresAt,
      otpSentAt: now,
      otpAttempts: 0,
      failedLoginAttempts: 0,
      createdAt: now,
    });
  }

  try {
    await sendEmail(c.env, {
      to: email,
      subject: `${otp} is your FloraScan verification code`,
      html: `
        <div style="font-family: system-ui, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #dfe7e0; border-radius: 12px;">
          <h2 style="color: #2e7d32; margin-top: 0;">🌿 FloraScan Email Verification</h2>
          <p>Hi ${name},</p>
          <p>Use this 6-digit security code to verify your email address:</p>
          <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; text-align: center; padding: 16px; background: #f4f7f4; border-radius: 8px; margin: 20px 0;">
            ${otp}
          </div>
          <p style="color: #6b7a70; font-size: 14px;">This code expires in 10 minutes.</p>
        </div>
      `,
      devLog: `\n[DEV EMAIL] Verification OTP for ${email}: ${otp} (expires in 10 min)\n`,
    });
  } catch (err) {
    return c.json({ error: err.message }, 502);
  }

  return c.json(
    {
      requiresVerification: true,
      email,
      message: "Verification code sent. Please check your email inbox.",
    },
    201
  );
});

auth.post("/verify-email", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, verifyEmailSchema);
  if (error) return c.json({ error }, 400);

  const { email, otp } = data;
  const users = c.get("db").collection("users");
  const user = await users.findOne({ email });
  if (!user) return c.json({ error: "Invalid verification code or email" }, 400);

  if (user.emailVerified === true) {
    await createSessionAndIssueTokens(c, user);
    return c.json({ user: { id: user._id, name: user.name, email } });
  }

  if ((user.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
    return c.json({ error: "Too many wrong attempts. Please request a new code." }, 429);
  }

  if (!user.otpExpiresAt || new Date(user.otpExpiresAt) < new Date()) {
    return c.json({ error: "Verification code expired. Please request a new code." }, 400);
  }

  const candidateHash = await sha256(`${email}:${otp}`);
  if (candidateHash !== user.otpHash) {
    await users.updateOne({ _id: user._id }, { $inc: { otpAttempts: 1 } });
    const remaining = MAX_OTP_ATTEMPTS - ((user.otpAttempts || 0) + 1);
    return c.json(
      {
        error:
          remaining > 0
            ? `Invalid verification code (${remaining} attempts left)`
            : "Too many wrong attempts. Please request a new code.",
      },
      400
    );
  }

  await users.updateOne(
    { _id: user._id },
    {
      $set: { emailVerified: true, verifiedAt: new Date() },
      $unset: { otpHash: "", otpExpiresAt: "", otpAttempts: "", otpSentAt: "" },
    }
  );

  await createSessionAndIssueTokens(c, user);
  return c.json({ user: { id: user._id, name: user.name, email } });
});

auth.post("/resend-otp", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, emailOnlySchema);
  if (error) return c.json({ error }, 400);

  const { email } = data;
  const users = c.get("db").collection("users");
  const user = await users.findOne({ email });

  // Generic response if user does not exist or is already verified
  if (!user || user.emailVerified === true) {
    return c.json({ message: "If your account is pending verification, a code has been sent." });
  }

  const now = new Date();
  if (user.otpSentAt && now.getTime() - new Date(user.otpSentAt).getTime() < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil(
      (RESEND_COOLDOWN_MS - (now.getTime() - new Date(user.otpSentAt).getTime())) / 1000
    );
    return c.json({ error: `Please wait ${waitSec}s before requesting a new code` }, 429);
  }

  const otp = generateOtp();
  const otpHash = await sha256(`${email}:${otp}`);

  await users.updateOne(
    { _id: user._id },
    {
      $set: {
        otpHash,
        otpExpiresAt: new Date(now.getTime() + OTP_TTL_MS),
        otpSentAt: now,
        otpAttempts: 0,
      },
    }
  );

  try {
    await sendEmail(c.env, {
      to: email,
      subject: `${otp} is your FloraScan verification code`,
      html: `<p>Your new FloraScan verification code is: <strong>${otp}</strong> (expires in 10 minutes).</p>`,
      devLog: `\n[DEV EMAIL] Resent Verification OTP for ${email}: ${otp}\n`,
    });
  } catch (err) {
    return c.json({ error: err.message }, 502);
  }

  return c.json({ message: "A new verification code has been sent to your email." });
});

auth.post("/login", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, loginSchema);
  if (error) return c.json({ error }, 400);

  const { email, password } = data;
  const users = c.get("db").collection("users");
  const user = await users.findOne({ email });

  // Check temporary account lockout
  if (user?.lockUntil && new Date(user.lockUntil) > new Date()) {
    return c.json({ error: "Too many failed attempts. Please try again later." }, 429);
  }

  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) {
    if (user) {
      const attempts = (user.failedLoginAttempts || 0) + 1;
      const update = { $set: { failedLoginAttempts: attempts } };
      if (attempts >= MAX_FAILED_LOGINS) {
        update.$set.lockUntil = new Date(Date.now() + LOCKOUT_MS);
      }
      await users.updateOne({ _id: user._id }, update);
      // Small progressive delay on repeated failures
      await new Promise((r) => setTimeout(r, Math.min(1500, attempts * 250)));
    }
    // Generic error message prevents account enumeration
    return c.json({ error: "Invalid email or password" }, 401);
  }

  // Reset failed login counter on valid password
  if (user.failedLoginAttempts || user.lockUntil) {
    await users.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0 }, $unset: { lockUntil: "" } }
    );
  }

  if (user.emailVerified === false) {
    return c.json(
      {
        error: "Please verify your email address before logging in.",
        requiresVerification: true,
        email: user.email,
      },
      403
    );
  }

  await createSessionAndIssueTokens(c, user);
  return c.json({ user: { id: user._id, name: user.name, email: user.email } });
});

auth.post("/refresh", async (c) => {
  const refreshToken = getCookie(c, "refresh_token");
  if (!refreshToken) return c.json({ error: "Session expired" }, 401);

  const db = c.get("db");
  const tokenHash = await sha256(refreshToken);
  const sessions = db.collection("sessions");
  const session = await sessions.findOne({ tokenHash });

  if (!session || new Date(session.expiresAt) < new Date()) {
    if (session) await sessions.deleteOne({ _id: session._id });
    clearAuthCookies(c);
    return c.json({ error: "Session expired, please log in again" }, 401);
  }

  const user = await db.collection("users").findOne({ _id: session.userId });
  if (!user) {
    await sessions.deleteOne({ _id: session._id });
    clearAuthCookies(c);
    return c.json({ error: "Session invalid" }, 401);
  }

  // Rotate refresh token (single-use)
  await sessions.deleteOne({ _id: session._id });
  await createSessionAndIssueTokens(c, user);

  return c.json({ user: { id: user._id, name: user.name, email: user.email } });
});

auth.post("/logout", async (c) => {
  const refreshToken = getCookie(c, "refresh_token");
  if (refreshToken) {
    const tokenHash = await sha256(refreshToken);
    await c.get("db").collection("sessions").deleteOne({ tokenHash });
  }
  clearAuthCookies(c);
  return c.json({ message: "Logged out" });
});

auth.post("/forgot-password", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, emailOnlySchema);
  if (error) return c.json({ error }, 400);

  const { email } = data;
  const db = c.get("db");
  const user = await db.collection("users").findOne({ email });

  if (user) {
    const rawToken = randomHex(32);
    const tokenHash = await sha256(rawToken);
    const now = new Date();

    // Invalidate previous unused reset tokens for this user
    await db.collection("password_resets").deleteMany({ userId: user._id });
    await db.collection("password_resets").insertOne({
      userId: user._id,
      tokenHash,
      used: false,
      expiresAt: new Date(now.getTime() + RESET_TTL_MS),
      createdAt: now,
    });

    const frontendBase = (c.env.FRONTEND_URL || "http://localhost:5173").split(",")[0].trim();
    const resetUrl = `${frontendBase}/reset-password?token=${rawToken}`;

    try {
      await sendEmail(c.env, {
        to: email,
        subject: "Reset your FloraScan password",
        html: `
          <div style="font-family: system-ui, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #dfe7e0; border-radius: 12px;">
            <h2 style="color: #2e7d32; margin-top: 0;">🌿 Password Reset Request</h2>
            <p>Click the button below to set a new password. This link expires in 15 minutes and can only be used once.</p>
            <p style="margin: 24px 0;"><a href="${resetUrl}" style="background:#2e7d32;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Reset Password</a></p>
            <p style="color: #6b7a70; font-size: 13px;">If you did not request this, you can safely ignore this email.</p>
          </div>
        `,
        devLog: `\n[DEV EMAIL] Password reset link for ${email}: ${resetUrl}\n`,
      });
    } catch (err) {
      return c.json({ error: err.message }, 502);
    }
  }

  // Generic response prevents email enumeration
  return c.json({
    message: "If an account exists for that email, a password reset link has been sent.",
  });
});

auth.post("/reset-password", authRateLimit, async (c) => {
  const { data, error } = await parseBody(c, resetPasswordSchema);
  if (error) return c.json({ error }, 400);

  const db = c.get("db");
  const tokenHash = await sha256(data.token);
  const resets = db.collection("password_resets");
  const record = await resets.findOne({ tokenHash, used: false });

  if (!record || new Date(record.expiresAt) < new Date()) {
    return c.json({ error: "Reset link is invalid or has expired" }, 400);
  }

  const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);

  // Atomically mark token as used
  const claimed = await resets.findOneAndUpdate(
    { _id: record._id, used: false },
    { $set: { used: true, usedAt: new Date() } }
  );
  if (!claimed) {
    return c.json({ error: "Reset link has already been used" }, 400);
  }

  await db.collection("users").updateOne(
    { _id: record.userId },
    {
      $set: { passwordHash, emailVerified: true, failedLoginAttempts: 0 },
      $unset: { lockUntil: "", otpHash: "", otpExpiresAt: "" },
    }
  );

  // Revoke all active sessions for this user
  await db.collection("sessions").deleteMany({ userId: record.userId });
  clearAuthCookies(c);

  return c.json({ message: "Password has been reset. Please log in with your new password." });
});

auth.get("/me", requireAuth, async (c) => {
  const user = await c
    .get("db")
    .collection("users")
    .findOne({ _id: new ObjectId(c.get("userId")) });
  if (!user) return c.json({ error: "User not found" }, 404);
  return c.json({ id: user._id, name: user.name, email: user.email });
});

export default auth;
