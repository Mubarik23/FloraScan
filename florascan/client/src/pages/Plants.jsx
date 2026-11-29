import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";

const empty = { name: "", crop: "", location: "", notes: "", image: "" };

function resizePlantImage(file, maxSize = 600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
      URL.revokeObjectURL(url);
      resolve(dataUrl);
    };
    img.onerror = () => reject(new Error("Could not read this image"));
    img.src = url;
  });
}

export default function Plants() {
  const [plants, setPlants] = useState([]);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setPlants(await api("/api/plants"));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  async function pickImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      return setError("Please choose an image file (JPG, PNG, WEBP)");
    }
    try {
      const dataUrl = await resizePlantImage(file);
      setForm((prev) => ({ ...prev, image: dataUrl }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function save(e) {
    e.preventDefault();
    setError("");
    try {
      if (editingId) await api(`/api/plants/${editingId}`, { method: "PUT", body: form });
      else await api("/api/plants", { method: "POST", body: form });
      setForm(empty);
      setEditingId(null);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function edit(p) {
    setEditingId(p._id);
    setForm({
      name: p.name,
      crop: p.crop || "",
      location: p.location || "",
      notes: p.notes || "",
      image: p.image || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(id) {
    if (!confirm("Delete this plant and all its scans?")) return;
    try {
      await api(`/api/plants/${id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>My Plants</h2>
          <p className="muted small-text">
            Register and organize your crops so you can track leaf health over time.
          </p>
        </div>
        <span className="badge neutral">{plants.length} Registered</span>
      </div>

      {error && <div className="alert">{error}</div>}

      <form className="card form-grid" onSubmit={save}>
        <h3 style={{ gridColumn: "1 / -1" }}>
          {editingId ? "✏️ Edit Plant" : "➕ Add a New Plant"}
        </h3>
        <input
          name="name"
          placeholder="Plant name (e.g. Backyard Tomato) *"
          value={form.name}
          onChange={change}
        />
        <input
          name="crop"
          placeholder="Crop type (e.g. Tomato, Apple)"
          value={form.crop}
          onChange={change}
        />
        <input
          name="location"
          placeholder="Location (e.g. Greenhouse, Bed A)"
          value={form.location}
          onChange={change}
          style={{ gridColumn: "1 / -1" }}
        />

        {/* Plant Photo Upload */}
        <div style={{ gridColumn: "1 / -1" }}>
          <label
            className="dropzone"
            style={{ minHeight: form.image ? "auto" : "120px", padding: "12px" }}
          >
            {form.image ? (
              <img
                src={form.image}
                alt="Plant preview"
                style={{ maxHeight: "180px", borderRadius: "10px", objectFit: "cover" }}
              />
            ) : (
              <>
                <span style={{ fontSize: "1.4rem" }}>📷</span>
                <span className="small-text">
                  <strong>Upload plant photo</strong> (optional)
                </span>
              </>
            )}
            <input type="file" accept="image/*" onChange={pickImage} hidden />
          </label>
          {form.image && (
            <button
              type="button"
              className="btn small ghost"
              style={{ marginTop: "8px" }}
              onClick={() => setForm((prev) => ({ ...prev, image: "" }))}
            >
              Remove photo
            </button>
          )}
        </div>

        <textarea
          name="notes"
          placeholder="Care notes, soil type, planting date..."
          value={form.notes}
          onChange={change}
          rows={2}
        />
        <div className="row">
          <button className="btn">{editingId ? "Update Plant" : "Add Plant"}</button>
          {editingId && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setEditingId(null);
                setForm(empty);
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      {loading ? (
        <p className="muted">Loading your plants...</p>
      ) : plants.length === 0 ? (
        <div className="card center" style={{ padding: "40px 20px" }}>
          <div style={{ fontSize: "2rem" }}>🪴</div>
          <h3>No Plants Yet</h3>
          <p className="muted">Add your first plant above to start tracking its scans.</p>
        </div>
      ) : (
        <div className="grid">
          {plants.map((p) => (
            <div className="card" key={p._id}>
              {p.image && (
                <img
                  src={p.image}
                  alt={p.name}
                  style={{
                    width: "100%",
                    height: "170px",
                    objectFit: "cover",
                    borderRadius: "10px",
                  }}
                />
              )}
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div>
                  <h3>🌿 {p.name}</h3>
                  <div className="row" style={{ marginTop: "6px", gap: "6px" }}>
                    {p.crop && <span className="badge ok">{p.crop}</span>}
                    {p.location && <span className="badge neutral">📍 {p.location}</span>}
                  </div>
                </div>
              </div>
              {p.notes && <p className="small-text muted">{p.notes}</p>}
              <div className="row" style={{ marginTop: "auto", paddingTop: "6px" }}>
                <Link className="btn small" to={`/scan?plantId=${p._id}`}>
                  📷 Scan
                </Link>
                <button className="btn small ghost" onClick={() => edit(p)}>
                  Edit
                </button>
                <button className="btn small danger" onClick={() => remove(p._id)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
