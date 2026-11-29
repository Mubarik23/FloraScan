import { Hono } from "hono";
import { ObjectId } from "mongodb";
import { requireAuth } from "../middleware.js";
import { cleanStr, toObjectId } from "../validate.js";

const plants = new Hono();
plants.use("*", requireAuth);

const col = (c) => c.get("db").collection("plants");
const owner = (c) => new ObjectId(c.get("userId"));

const MAX_PLANT_IMAGE_LEN = 500_000; // ~375 KB base64 data URL
const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function readPlant(body) {
  const name = cleanStr(body.name, 60);
  if (!name) return { error: "Plant name is required" };

  let image = "";
  if (typeof body.image === "string" && body.image.trim()) {
    const raw = body.image.trim();
    if (raw.length > MAX_PLANT_IMAGE_LEN) {
      return { error: "Plant image is too large (max ~350 KB)" };
    }
    if (!IMAGE_DATA_URL_RE.test(raw)) {
      return { error: "Plant image must be a valid JPG, PNG, or WEBP photo" };
    }
    image = raw;
  }

  return {
    data: {
      name,
      crop: cleanStr(body.crop, 40),
      location: cleanStr(body.location, 80),
      notes: cleanStr(body.notes, 500),
      image,
    },
  };
}

// CREATE
plants.post("/", async (c) => {
  const { data, error } = readPlant(await c.req.json().catch(() => ({})));
  if (error) return c.json({ error }, 400);
  const doc = { ...data, userId: owner(c), createdAt: new Date() };
  const r = await col(c).insertOne(doc);
  return c.json({ ...doc, _id: r.insertedId }, 201);
});

// READ all
plants.get("/", async (c) => {
  const list = await col(c).find({ userId: owner(c) }).sort({ createdAt: -1 }).toArray();
  return c.json(list);
});

// READ one
plants.get("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const doc = await col(c).findOne({ _id, userId: owner(c) });
  if (!doc) return c.json({ error: "Plant not found" }, 404);
  return c.json(doc);
});

// UPDATE
plants.put("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const { data, error } = readPlant(await c.req.json().catch(() => ({})));
  if (error) return c.json({ error }, 400);
  const r = await col(c).findOneAndUpdate(
    { _id, userId: owner(c) },
    { $set: { ...data, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!r) return c.json({ error: "Plant not found" }, 404);
  return c.json(r);
});

// DELETE (also removes that plant's scans)
plants.delete("/:id", async (c) => {
  const _id = toObjectId(c.req.param("id"));
  if (!_id) return c.json({ error: "Invalid id" }, 400);
  const r = await col(c).deleteOne({ _id, userId: owner(c) });
  if (!r.deletedCount) return c.json({ error: "Plant not found" }, 404);
  await c.get("db").collection("scans").deleteMany({ plantId: _id, userId: owner(c) });
  return c.json({ message: "Plant deleted" });
});

export default plants;
