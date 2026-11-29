import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sign } from "hono/jwt";
import { MongoClient } from "mongodb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname);

// Load .dev.vars into process.env for testing
for (const f of [".dev.vars", ".env"]) {
  const p = path.join(rootDir, f);
  if (fs.existsSync(p)) {
    for (const line of fs.readFileSync(p, "utf-8").split("\n")) {
      const t = line.trim();
      if (t && !t.startsWith("#") && t.includes("=")) {
        const [k, ...v] = t.split("=");
        if (!process.env[k.trim()]) process.env[k.trim()] = v.join("=").trim();
      }
    }
  }
}

const { default: app } = await import("./src/index.js");

const TEST_ENV = {
  MONGODB_URI: process.env.MONGODB_URI,
  JWT_SECRET: process.env.JWT_SECRET || "test-jwt-secret-key",
  NODE_ENV: "test",
  FRONTEND_URL: "http://localhost:5173",
};

const req = (urlPath, { method = "GET", body, headers = {}, ip = "10.0.0.1" } = {}) =>
  app.request(
    `http://127.0.0.1:8787${urlPath}`,
    {
      method,
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": ip,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    },
    TEST_ENV
  );

const testEmail = `sec_test_${Date.now()}@example.com`;
const testIp1 = `192.0.2.${Math.floor(Math.random() * 200) + 1}`;
const testIp2 = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;

test.after(async () => {
  if (!TEST_ENV.MONGODB_URI) return;
  const client = new MongoClient(TEST_ENV.MONGODB_URI);
  await client.connect();
  const db = client.db();
  const user = await db.collection("users").findOne({ email: testEmail });
  if (user) {
    await db.collection("sessions").deleteMany({ userId: user._id });
    await db.collection("password_resets").deleteMany({ userId: user._id });
    await db.collection("users").deleteOne({ _id: user._id });
  }
  await db.collection("rate_limits").deleteMany({
    _id: { $regex: `(^auth:ip:(${testIp1}|${testIp2})|^auth:acct:${testEmail})` },
  });
  await client.close();
});

test("1. Invalid input: rejects bad email, short/common password, and strips Mongo $ operators", async () => {
  const badEmail = await req("/api/auth/signup", {
    method: "POST",
    ip: testIp1,
    body: { name: "Test", email: "not-an-email", password: "StrongPass99!" },
  });
  assert.equal(badEmail.status, 400);

  const shortPw = await req("/api/auth/signup", {
    method: "POST",
    ip: testIp1,
    body: { name: "Test", email: testEmail, password: "12345" },
  });
  assert.equal(shortPw.status, 400);

  const commonPw = await req("/api/auth/signup", {
    method: "POST",
    ip: testIp1,
    body: { name: "Test", email: testEmail, password: "password123" },
  });
  assert.equal(commonPw.status, 400);

  // NoSQL injection attempt in login
  const nosql = await req("/api/auth/login", {
    method: "POST",
    ip: testIp1,
    body: { email: { $ne: null }, password: { $gt: "" } },
  });
  assert.equal(nosql.status, 400);
});

test("2. Duplicate signup: returns 409 for already-verified email", async () => {
  const client = new MongoClient(TEST_ENV.MONGODB_URI);
  await client.connect();
  const db = client.db();

  // Signup first time
  const r1 = await req("/api/auth/signup", {
    method: "POST",
    ip: testIp2,
    body: { name: "Sec User", email: testEmail, password: "StrongPassword!99" },
  });
  assert.equal(r1.status, 201);
  const d1 = await r1.json();
  assert.equal(d1.requiresVerification, true);
  assert.equal(d1.devOtp, undefined, "OTP must never be leaked in HTTP response");

  // Mark verified directly in DB to simulate completed OTP verification
  await db.collection("users").updateOne({ email: testEmail }, { $set: { emailVerified: true } });
  await client.close();

  // Duplicate signup
  const r2 = await req("/api/auth/signup", {
    method: "POST",
    ip: testIp2,
    body: { name: "Sec User", email: testEmail, password: "StrongPassword!99" },
  });
  assert.equal(r2.status, 409);
});

test("3. Wrong password: returns generic 401 message", async () => {
  const res = await req("/api/auth/login", {
    method: "POST",
    ip: testIp2,
    body: { email: testEmail, password: "WrongPassword!99" },
  });
  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.error, "Invalid email or password");
});

test("4. Rate limiting: blocks after 5 attempts per 15 min with 429", async () => {
  const rlIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  let lastStatus = 0;
  for (let i = 0; i < 6; i++) {
    const res = await req("/api/auth/login", {
      method: "POST",
      ip: rlIp,
      body: { email: `rl_${i}@example.com`, password: "WrongPassword!99" },
    });
    lastStatus = res.status;
  }
  assert.equal(lastStatus, 429);
});

test("5. Expired token: rejects expired JWT access token with 401", async () => {
  const expiredToken = await sign(
    {
      sub: "6b0c0ae9b93cade176d5fb38",
      email: testEmail,
      type: "access",
      exp: Math.floor(Date.now() / 1000) - 60, // expired 1 min ago
    },
    TEST_ENV.JWT_SECRET,
    "HS256"
  );

  const res = await req("/api/auth/me", {
    method: "GET",
    headers: { Cookie: `access_token=${expiredToken}` },
  });
  assert.equal(res.status, 401);
});
