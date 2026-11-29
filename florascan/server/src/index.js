import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { MongoClient } from "mongodb";
import auth from "./routes/auth.js";
import plants from "./routes/plants.js";
import scans from "./routes/scans.js";
import ai from "./routes/ai.js";
import { requireCsrf } from "./middleware.js";

const app = new Hono();

// Helper to resolve env vars from c.env (Workers) or process.env (Node)
export const getEnv = (c, key) =>
  (c.env && c.env[key]) || (typeof process !== "undefined" && process.env?.[key]) || "";

// Force HTTPS in production
app.use("*", async (c, next) => {
  const nodeEnv = getEnv(c, "NODE_ENV");
  const proto = c.req.header("x-forwarded-proto");
  if (nodeEnv === "production" && proto && proto !== "https") {
    const url = new URL(c.req.url);
    url.protocol = "https:";
    return c.redirect(url.toString(), 301);
  }
  await next();
});

// Security headers (CSP, X-Content-Type-Options, X-Frame-Options, HSTS)
app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:"],
      scriptSrc: ["'self'", "https://challenges.cloudflare.com"],
      frameSrc: ["https://challenges.cloudflare.com"],
    },
    xFrameOptions: "DENY",
    xContentTypeOptions: "nosniff",
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    referrerPolicy: "strict-origin-when-cross-origin",
  })
);

// Strict CORS: allow only configured frontend origins with credentials
app.use("*", async (c, next) => {
  const configured = getEnv(c, "FRONTEND_URL") || "http://localhost:5173";
  const allowed = configured
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // In local dev, allow both localhost:5173 and 127.0.0.1:5173 if one is configured
  if (getEnv(c, "NODE_ENV") !== "production") {
    if (allowed.includes("http://localhost:5173") && !allowed.includes("http://127.0.0.1:5173")) {
      allowed.push("http://127.0.0.1:5173");
    }
  }

  return cors({
    origin: (origin) => (origin && allowed.includes(origin) ? origin : null),
    allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
    maxAge: 86400,
  })(c, next);
});

// MongoDB connection + env injection per request
app.use("/api/*", async (c, next) => {
  c.env = {
    MONGODB_URI: getEnv(c, "MONGODB_URI"),
    JWT_SECRET: getEnv(c, "JWT_SECRET"),
    GEMINI_API_KEY: getEnv(c, "GEMINI_API_KEY"),
    GEMINI_MODEL: getEnv(c, "GEMINI_MODEL") || "gemini-3.5-flash-lite",
    FRONTEND_URL: getEnv(c, "FRONTEND_URL") || "http://localhost:5173",
    RESEND_API_KEY: getEnv(c, "RESEND_API_KEY"),
    EMAIL_FROM: getEnv(c, "EMAIL_FROM"),
    TURNSTILE_SECRET_KEY: getEnv(c, "TURNSTILE_SECRET_KEY"),
    NODE_ENV: getEnv(c, "NODE_ENV") || "development",
    ...(c.env || {}),
  };

  if (!c.env.JWT_SECRET) {
    return c.json({ error: "Server configuration error" }, 500);
  }

  const uri = c.env.MONGODB_URI;
  if (!uri || uri.includes("USER:PASS") || uri.includes("<db_password>")) {
    return c.json({ error: "Database is not configured" }, 500);
  }

  let client;
  try {
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    c.set("db", client.db());
  } catch (err) {
    console.error("MongoDB connection failed:", err.message);
    return c.json({ error: "Service temporarily unavailable" }, 503);
  }

  try {
    await next();
  } finally {
    if (client) {
      let isWorkerCtx = false;
      try {
        isWorkerCtx = Boolean(c.executionCtx && typeof c.executionCtx.waitUntil === "function");
      } catch {
        isWorkerCtx = false;
      }

      if (isWorkerCtx) {
        c.executionCtx.waitUntil(client.close().catch(() => {}));
      } else {
        client.close().catch(() => {});
      }
    }
  }
});

// CSRF protection on state-changing cookie-authenticated routes
app.use("/api/plants/*", requireCsrf);
app.use("/api/scans/*", requireCsrf);
app.use("/api/ai/*", requireCsrf);
app.use("/api/auth/logout", requireCsrf);

app.get("/", (c) => c.json({ name: "FloraScan API", status: "ok" }));

app.route("/api/auth", auth);
app.route("/api/plants", plants);
app.route("/api/scans", scans);
app.route("/api/ai", ai);

app.notFound((c) => c.json({ error: "Route not found" }, 404));

// Never leak stack traces or internal DB errors to the client
app.onError((err, c) => {
  console.error("Unhandled server error:", err.message);
  return c.json({ error: "Something went wrong on the server" }, 500);
});

export default app;
