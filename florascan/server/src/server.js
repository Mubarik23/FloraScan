import { serve } from "@hono/node-server";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

// Load environment variables from .dev.vars and .env into process.env
function loadEnv() {
  for (const f of [".dev.vars", ".env"]) {
    const fullPath = path.join(rootDir, f);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, "utf-8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
          const [key, ...vals] = trimmed.split("=");
          const k = key.trim();
          const v = vals.join("=").trim().replace(/^["']|["']$/g, "");
          if (v && !process.env[k]) {
            process.env[k] = v;
          }
        }
      }
    }
  }
}

loadEnv();

// Import app AFTER process.env is populated
const { default: app } = await import("./index.js");

const port = 8787;
console.log(`\n🌿 FloraScan API running on http://127.0.0.1:${port}`);
console.log(`MongoDB Database: ${process.env.MONGODB_URI ? "Configured ✓" : "Missing ❌"}`);
console.log(`Gemini AI Key:    ${process.env.GEMINI_API_KEY ? "Configured ✓" : "Missing ❌"}\n`);

serve({
  fetch: app.fetch,
  port,
});
