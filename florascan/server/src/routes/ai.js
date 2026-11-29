import { Hono } from "hono";
import { requireAuth } from "../middleware.js";
import { cleanStr } from "../validate.js";

const ai = new Hono();
ai.use("*", requireAuth);

const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BASE64 = 5_000_000; // ~3.5 MB image; client resizes before sending

const PROMPT = `You are an expert plant pathologist. Look at the leaf photo and diagnose it.
Reply with ONLY a JSON object (no markdown) with exactly these keys:
{
  "isPlant": boolean,            // false if the image is not a plant leaf
  "crop": string,                // e.g. "Tomato", "Apple", "Potato"
  "condition": string,           // e.g. "Early blight", or "Healthy"
  "isHealthy": boolean,
  "confidence": number,          // 0-100, your honest certainty
  "pathogenType": string,        // "Fungal", "Bacterial", "Viral", "Pest", "Oomycete", "Nutrient", or "None"
  "summary": string,             // 1-2 plain-language sentences
  "symptoms": string[],          // 3-5 visible symptoms
  "treatments": string[],        // 3-5 steps, organic first then chemical
  "prevention": string[]         // 3-5 prevention tips
}
If the image is not a plant leaf, set isPlant=false and use empty strings/arrays for the rest.
If you are unsure, lower the confidence instead of guessing.`;

// List of models to try in order of speed and availability
const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
];

ai.post("/diagnose", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const image = typeof body.image === "string" ? body.image : "";
  const mime = cleanStr(body.mimeType, 30);

  if (!image) return c.json({ error: "Please upload a leaf photo" }, 400);
  if (!ALLOWED.includes(mime))
    return c.json({ error: "Only JPG, PNG or WEBP images are allowed" }, 400);
  if (image.length > MAX_BASE64)
    return c.json({ error: "Image is too large, try a smaller photo" }, 413);

  const apiKey = c.env.GEMINI_API_KEY;
  if (!apiKey) {
    return c.json({ error: "Gemini API key is not configured in server/.dev.vars" }, 500);
  }

  let text = "";
  let lastError = "";

  // Try available models with fallback
  for (const model of MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: PROMPT },
                { inline_data: { mime_type: mime, data: image } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text) break;
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError = errData?.error?.message || `HTTP ${res.status}`;
        console.warn(`Model ${model} failed (${lastError}), trying next...`);
      }
    } catch (e) {
      lastError = e.message;
      console.warn(`Model ${model} fetch exception (${e.message}), trying next...`);
    }
  }

  if (!text) {
    console.error("All Gemini vision models failed. Last error:", lastError);
    return c.json({ error: "AI diagnostic service is currently busy. Please try again." }, 502);
  }

  let r;
  try {
    r = JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    return c.json({ error: "AI returned an unreadable response. Please try another photo." }, 502);
  }

  if (!r.isPlant) {
    return c.json(
      { error: "This doesn't look like a plant leaf. Please capture a clear leaf photo." },
      422
    );
  }

  const arr = (v) => (Array.isArray(v) ? v.slice(0, 6).map((x) => String(x)) : []);
  return c.json({
    crop: cleanStr(r.crop, 60),
    condition: cleanStr(r.condition, 120),
    isHealthy: Boolean(r.isHealthy),
    confidence: Math.min(100, Math.max(0, Number(r.confidence) || 0)),
    pathogenType: cleanStr(r.pathogenType, 40),
    summary: cleanStr(r.summary, 600),
    symptoms: arr(r.symptoms),
    treatments: arr(r.treatments),
    prevention: arr(r.prevention),
  });
});

export default ai;
