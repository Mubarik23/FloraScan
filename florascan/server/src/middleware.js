import { verify } from "hono/jwt";
import { getCookie } from "hono/cookie";

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Protects routes: reads httpOnly "access_token" cookie (or Bearer header), verifies JWT
export const requireAuth = async (c, next) => {
  const secret = c.env?.JWT_SECRET;
  if (!secret) {
    return c.json({ error: "Server authentication is misconfigured" }, 500);
  }

  const cookieToken = getCookie(c, "access_token");
  const header = c.req.header("Authorization") || "";
  const bearerToken = header.startsWith("Bearer ") ? header.slice(7) : null;
  const token = cookieToken || bearerToken;

  if (!token) return c.json({ error: "Please log in first" }, 401);

  try {
    const payload = await verify(token, secret, "HS256");
    if (payload.type && payload.type !== "access") {
      return c.json({ error: "Invalid token type" }, 401);
    }
    c.set("userId", payload.sub);
    c.set("authViaCookie", Boolean(cookieToken && !bearerToken));
    await next();
  } catch {
    return c.json({ error: "Session expired, please log in again" }, 401);
  }
};

// Double-submit CSRF protection for cookie-authenticated state-changing requests
export const requireCsrf = async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return next();
  }

  // Only enforce CSRF when request relies on cookies (not explicit Bearer token)
  const hasCookieAuth = Boolean(getCookie(c, "access_token") || getCookie(c, "refresh_token"));
  const header = c.req.header("Authorization") || "";
  if (!hasCookieAuth || header.startsWith("Bearer ")) {
    return next();
  }

  const csrfCookie = getCookie(c, "csrf_token");
  const csrfHeader = c.req.header("X-CSRF-Token");
  if (!csrfCookie || !csrfHeader || !timingSafeEqual(csrfCookie, csrfHeader)) {
    return c.json({ error: "Invalid or missing CSRF token" }, 403);
  }

  await next();
};

export function getClientIp(c) {
  return (
    c.req.header("CF-Connecting-IP") ||
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "127.0.0.1"
  );
}

/**
 * MongoDB-backed fixed-window rate limiter (works across Cloudflare Workers & Node.js).
 */
export function rateLimit({ prefix, max = 5, windowMs = 15 * 60 * 1000, keyFn }) {
  return async (c, next) => {
    const db = c.get("db");
    if (!db) return next();

    const ip = getClientIp(c);
    const extraKey = keyFn ? await keyFn(c) : "";
    const keys = extraKey ? [`${prefix}:ip:${ip}`, `${prefix}:acct:${extraKey}`] : [`${prefix}:ip:${ip}`];

    const col = db.collection("rate_limits");
    const now = Date.now();

    for (const key of keys) {
      const record = await col.findOne({ _id: key });
      if (record && record.resetAt > now) {
        if (record.count >= max) {
          const retryAfter = Math.ceil((record.resetAt - now) / 1000);
          c.header("Retry-After", String(retryAfter));
          return c.json(
            { error: `Too many requests. Please try again in ${Math.ceil(retryAfter / 60)} minute(s).` },
            429
          );
        }
        await col.updateOne({ _id: key }, { $inc: { count: 1 } });
      } else {
        await col.updateOne(
          { _id: key },
          { $set: { count: 1, resetAt: now + windowMs } },
          { upsert: true }
        );
      }
    }

    await next();
  };
}
