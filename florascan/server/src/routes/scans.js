import { Hono } from "hono";
import { ObjectId } from "mongodb";
import { requireAuth } from "../middleware.js";
import { cleanStr, toObjectId } from "../validate.js";

const scans = new Hono();
scans.use("*", requireAuth);

const col = (c) => c.get("db").collection("scans");
const owner = (c) => new ObjectId(c.get("userId"));

const list = (v, n = 8) =>
  Array.isArray(v) ? v.slice(0, n).map((x) => cleanStr(String(x), 300)) : [];

// CREATE: save an AI diagnosis to history
scans.post("/", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const condition = cleanStr(b.condition, 120);
  if (!condition) return c.json({ error: "Diagnosis is missing" }, 400);

  let plantId = null;
  if (b.plantId) {
    plantId = toObjectId(b.plantId);
    if (!plantId) return c.json({ error: "Invalid plant id" }, 400);
    const exists = await c.get("db").collection("plants").findOne({ _id: plantId, userId: owner(c) });
    if (!exists) return c.json({ error: "Plant not found" }, 404);
  }

  const confidence = Number(b.confidence);
  const doc = {
    userId: owner(c),
    plantId,
    crop: cleanStr(b.crop, 60),
    condition,
    isHealthy: Boolean(b.isHealthy),
    confidence: Number.isFinite(confidence) ? Math.min(100, Math.max(0, confidence)) : 0,
    pathogenType: cleanStr(b.pathogenType, 40),
    summary: cleanStr(b.summary, 600),
    symptoms: list(b.symptoms),
    treatments: list(b.treatments),
    prevention: list(b.prevention),
    modelUsed: cleanStr(b.modelUsed, 60),
    notes: cleanStr(b.notes, 500),
    createdAt: new Date(),
  };
  const r = await col(c).insertOne(doc);
  return c.json({ ...doc, _id: r.insertedId }, 201);
});

// READ all (optional ?plantId=)
scans.get("/", async (c) => {
  const filter = { userId: owner(c) };
  const pid = c.req.query("plantId");
  if (pid) {
    const id = toObjectId(pid);
    if (!id) return c.json({ error: "Invalid plant id" }, 400);
    filter.plantId = id;
  }
  const items = await col(c).find(filter).sort({ createdAt: -1 }).toArray();
  return c.json(items);
});

// READ one
scans.get("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const doc = await col(c).findOne({ _id, userId: owner(c) });
  if (!doc) return c.json({ error: "Scan not found" }, 404);
  return c.json(doc);
});

// UPDATE: notes and linked plant
scans.put("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const b = await c.req.json().catch(() => ({}));

  const set = { updatedAt: new Date() };
  if (b.notes !== undefined) set.notes = cleanStr(b.notes, 500);
  if (b.plantId !== undefined) {
    if (b.plantId === null || b.plantId === "") set.plantId = null;
    else {
      const pid = toObjectId(b.plantId);
      if (!pid) return c.json({ error: "Invalid plant id" }, 400);
      const exists = await c.get("db").collection("plants").findOne({ _id: pid, userId: owner(c) });
      if (!exists) return c.json({ error: "Plant not found" }, 404);
      set.plantId = pid;
    }
  }
  const r = await col(c).findOneAndUpdate(
    { _id, userId: owner(c) },
    { $set: set },
    { returnDocument: "after" }
  );
  if (!r) return c.json({ error: "Scan not found" }, 404);
  return c.json(r);
});

// DELETE
scans.delete("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const r = await col(c).deleteOne({ _id, userId: owner(c) });
  if (!r.deletedCount) return c.json({ error: "Scan not found" }, 404);
  return c.json({ message: "Scan deleted" });
});

export default scans;
