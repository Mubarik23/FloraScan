import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { diagnoseWithTrainedModel } from "../onnxModel.js";

const SAMPLES = [
  { label: "Tomato Early Blight", url: "/samples/tomato_early_blight.jpg" },
  { label: "Apple Scab", url: "/samples/apple_scab.jpg" },
  { label: "Corn Common Rust", url: "/samples/corn_common_rust.jpg" },
  { label: "Healthy Leaf", url: "/samples/healthy_leaf.jpg" },
];

const MODEL_OPTIONS = [
  {
    id: "trained",
    title: "🧠 My Trained Model (EfficientNet-B0)",
    subtitle: "Your custom PyTorch model (ONNX · 38 PlantVillage classes)",
  },
  {
    id: "gemini",
    title: "✨ Gemini Vision AI",
    subtitle: "Cloud multimodal leaf pathology analysis",
  },
];

// Shrinks the photo so uploads are fast and under the server limit
function resizeBlobOrFile(blob, maxSize = 800) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      URL.revokeObjectURL(url);
      resolve({ dataUrl, base64: dataUrl.split(",")[1] });
    };
    img.onerror = () => reject(new Error("Could not read this image"));
    img.src = url;
  });
}

export default function Scan() {
  const [searchParams] = useSearchParams();
  const [plants, setPlants] = useState([]);
  const [plantId, setPlantId] = useState(() => searchParams.get("plantId") || "");
  const [selectedModel, setSelectedModel] = useState("trained");
  const [image, setImage] = useState(null);
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/plants").then(setPlants).catch(() => {});
  }, []);

  async function processFile(file) {
    if (!file) return;
    setResult(null);
    setSaved(false);
    setError("");
    if (!file.type.startsWith("image/")) return setError("Please choose an image file");
    try {
      setImage(await resizeBlobOrFile(file));
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadSample(sampleUrl) {
    setResult(null);
    setSaved(false);
    setError("");
    try {
      const res = await fetch(sampleUrl);
      const blob = await res.blob();
      setImage(await resizeBlobOrFile(blob));
    } catch {
      setError("Could not load sample image");
    }
  }

  async function analyze() {
    setLoading(true);
    setError("");
    setResult(null);
    setSaved(false);
    setActiveTab("overview");
    try {
      if (selectedModel === "trained") {
        const res = await diagnoseWithTrainedModel(image.dataUrl);
        setResult(res);
      } else {
        const res = await api("/api/ai/diagnose", {
          method: "POST",
          body: { image: image.base64, mimeType: "image/jpeg" },
        });
        setResult({ ...res, modelUsed: "Gemini Vision AI" });
      }
    } catch (err) {
      setError(err.message || "Diagnosis failed");
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    try {
      await api("/api/scans", { method: "POST", body: { ...result, plantId: plantId || null } });
      setSaved(true);
    } catch (err) {
      setError(err.message);
    }
  }

  const conf = result ? Math.round(result.confidence) : 0;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (conf / 100) * circumference;

  const tabs = result
    ? [
        { id: "overview", label: "Overview" },
        ...(result.topPredictions?.length
          ? [{ id: "top5", label: "Top-5 Classes" }]
          : []),
        { id: "symptoms", label: `Symptoms (${result.symptoms?.length || 0})` },
        { id: "treatments", label: "Treatments" },
        { id: "prevention", label: "Prevention" },
      ]
    : [];

  return (
    <>
      <div className="page-header">
        <div>
          <h2>AI Leaf Pathology Scanner</h2>
          <p className="muted small-text">
            Choose between your custom trained EfficientNet-B0 model or Gemini Vision AI.
          </p>
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="scan-layout">
        {/* Left: Input, Model Picker & Sample Picker */}
        <div className="card">
          <h3>1. Leaf Photo</h3>
          <label
            className={`dropzone ${dragActive ? "drag-active" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              processFile(e.dataTransfer.files?.[0]);
            }}
          >
            {image ? (
              <img src={image.dataUrl} alt="Leaf preview" />
            ) : (
              <>
                <span style={{ fontSize: "2rem" }}>📷</span>
                <strong>Tap, drag & drop, or browse a leaf photo</strong>
                <span className="small-text muted">Supports JPG, PNG, WEBP</span>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => processFile(e.target.files?.[0])}
              hidden
            />
          </label>

          {image && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setImage(null);
                setResult(null);
                setSaved(false);
              }}
            >
              Clear photo
            </button>
          )}

          {/* Model Selector */}
          <div>
            <p className="muted small-text" style={{ marginBottom: "8px" }}>
              2. Select AI Model
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {MODEL_OPTIONS.map((m) => {
                const active = selectedModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedModel(m.id)}
                    style={{
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: "var(--radius-sm)",
                      border: active
                        ? "2px solid var(--primary)"
                        : "1px solid var(--card-border)",
                      background: active ? "var(--primary-soft)" : "var(--bg-elevated)",
                      color: "var(--text)",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{m.title}</div>
                    <div className="muted" style={{ fontSize: "0.78rem", marginTop: "2px" }}>
                      {m.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="muted small-text" style={{ marginBottom: "8px" }}>
              3. Link to one of your plants (optional)
            </p>
            <select value={plantId} onChange={(e) => setPlantId(e.target.value)}>
              <option value="">No plant selected</option>
              {plants.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} {p.crop ? `(${p.crop})` : ""}
                </option>
              ))}
            </select>
          </div>

          <button className="btn" disabled={!image || loading} onClick={analyze}>
            {loading
              ? selectedModel === "trained"
                ? "Running EfficientNet-B0..."
                : "Analyzing with Gemini..."
              : "🔍 Diagnose Leaf"}
          </button>

          <div style={{ borderTop: "1px solid var(--card-border)", paddingTop: "12px" }}>
            <p className="muted small-text" style={{ marginBottom: "8px" }}>
              Quick Test Samples:
            </p>
            <div className="samples-grid">
              {SAMPLES.map((s) => (
                <button
                  key={s.url}
                  type="button"
                  className="sample-btn"
                  onClick={() => loadSample(s.url)}
                >
                  <img src={s.url} alt={s.label} />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Diagnosis Results */}
        <div>
          {loading ? (
            <div className="card center" style={{ padding: "56px 24px" }}>
              <div style={{ fontSize: "2.2rem" }}>🔬</div>
              <h3>
                {selectedModel === "trained"
                  ? "Running Your Trained EfficientNet-B0 Model..."
                  : "Analyzing Leaf with Gemini Vision..."}
              </h3>
              <p className="muted">
                {selectedModel === "trained"
                  ? "Evaluating 224×224 tensor across 38 PlantVillage classes in WebAssembly."
                  : "Inspecting lesions, discoloration, and pathogen patterns."}
              </p>
            </div>
          ) : !result ? (
            <div className="card center" style={{ padding: "56px 24px" }}>
              <div style={{ fontSize: "2.4rem" }}>🌱</div>
              <h3>Ready to Diagnose</h3>
              <p className="muted" style={{ maxWidth: "380px", margin: "0 auto" }}>
                Upload a leaf photo, select <strong>My Trained Model</strong> or{" "}
                <strong>Gemini Vision AI</strong>, and click <strong>Diagnose Leaf</strong>.
              </p>
            </div>
          ) : (
            <div className="card">
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <div className="row" style={{ marginBottom: "8px", gap: "6px" }}>
                    <span className={`badge ${result.isHealthy ? "ok" : "bad"}`}>
                      {result.isHealthy ? "Healthy Foliage" : "Pathology Detected"}
                    </span>
                    {result.pathogenType && result.pathogenType !== "None" && (
                      <span className="badge neutral">{result.pathogenType}</span>
                    )}
                    {result.modelUsed && (
                      <span className="badge neutral">{result.modelUsed}</span>
                    )}
                  </div>
                  <h2 style={{ fontSize: "1.5rem" }}>{result.condition}</h2>
                  <p className="muted">Crop: {result.crop || "Unknown"}</p>
                </div>

                {/* Circular Confidence Gauge */}
                <div className="gauge-wrap">
                  <svg viewBox="0 0 84 84">
                    <circle className="gauge-bg" cx="42" cy="42" r={radius} />
                    <circle
                      className="gauge-fg"
                      cx="42"
                      cy="42"
                      r={radius}
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      style={{ stroke: result.isHealthy ? "var(--success)" : "var(--warning)" }}
                    />
                  </svg>
                  <div className="gauge-label">{conf}%</div>
                </div>
              </div>

              <div className="tabs">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`tab-btn ${activeTab === t.id ? "active" : ""}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {activeTab === "overview" && <p>{result.summary}</p>}

              {activeTab === "top5" && result.topPredictions && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {result.topPredictions.map((p, idx) => (
                    <div key={idx}>
                      <div className="row between small-text" style={{ marginBottom: "4px" }}>
                        <span>{p.label}</span>
                        <strong>{p.confidence}%</strong>
                      </div>
                      <div className="meter">
                        <div style={{ width: `${Math.min(100, p.confidence)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === "symptoms" && <ListSection items={result.symptoms} />}
              {activeTab === "treatments" && <ListSection items={result.treatments} />}
              {activeTab === "prevention" && <ListSection items={result.prevention} />}

              <p className="muted small-text">
                AI advice is a guide only. Confirm serious cases with a local agriculture expert.
              </p>

              <div className="row">
                <button className="btn" disabled={saved} onClick={save}>
                  {saved ? "✓ Saved to History" : "💾 Save to History"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function ListSection({ items }) {
  if (!items?.length) return <p className="muted">No items reported.</p>;
  return (
    <ul>
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}
