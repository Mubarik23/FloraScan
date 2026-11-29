import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function History() {
  const [scans, setScans] = useState([]);
  const [plants, setPlants] = useState([]);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // { id, notes, plantId }
  const [expandedId, setExpandedId] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const plantName = (id) => plants.find((p) => p._id === id)?.name;

  async function load() {
    try {
      const q = filter ? `?plantId=${filter}` : "";
      setScans(await api(`/api/scans${q}`));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    api("/api/plants").then(setPlants).catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, [filter]);

  async function saveEdit() {
    try {
      await api(`/api/scans/${editing.id}`, {
        method: "PUT",
        body: { notes: editing.notes, plantId: editing.plantId || null },
      });
      setEditing(null);
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function remove(id) {
    if (!confirm("Delete this scan?")) return;
    try {
      await api(`/api/scans/${id}`, { method: "DELETE" });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  const filteredScans = scans.filter((s) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (s.crop || "").toLowerCase().includes(q) ||
      (s.condition || "").toLowerCase().includes(q) ||
      (s.notes || "").toLowerCase().includes(q)
    );
  });

  const healthyCount = scans.filter((s) => s.isHealthy).length;
  const issueCount = scans.length - healthyCount;

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Scan History</h2>
          <p className="muted small-text">
            Review past AI leaf diagnoses, treatments, and field notes.
          </p>
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      {/* Summary Stats */}
      <div className="stats-bar">
        <div className="stat-card">
          <div className="muted small-text">Total Scans</div>
          <div className="stat-val">{scans.length}</div>
        </div>
        <div className="stat-card">
          <div className="muted small-text">Healthy</div>
          <div className="stat-val" style={{ color: "var(--success)" }}>
            {healthyCount}
          </div>
        </div>
        <div className="stat-card">
          <div className="muted small-text">Pathologies Detected</div>
          <div className="stat-val" style={{ color: "var(--warning)" }}>
            {issueCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="card">
        <div className="form-grid">
          <input
            placeholder="Search by crop, disease, or notes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All plants</option>
            {plants.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading scan history...</p>
      ) : filteredScans.length === 0 ? (
        <div className="card center" style={{ padding: "40px 20px" }}>
          <div style={{ fontSize: "2rem" }}>📋</div>
          <h3>No Scans Found</h3>
          <p className="muted">Save a diagnosis from the Scan Leaf tab to see it here.</p>
        </div>
      ) : (
        <div className="grid">
          {filteredScans.map((s) => {
            const isExpanded = expandedId === s._id;
            return (
              <div className="card" key={s._id}>
                <div className="row between" style={{ alignItems: "flex-start" }}>
                  <div>
                    <h3>{s.condition}</h3>
                    <p className="muted small-text">
                      {s.crop || "Unknown crop"}
                      {s.plantId && plantName(s.plantId) ? ` · 🌿 ${plantName(s.plantId)}` : ""}
                      {s.modelUsed ? ` · 🤖 ${s.modelUsed}` : ""}
                    </p>
                  </div>
                  <span className={`badge ${s.isHealthy ? "ok" : "bad"}`}>
                    {s.isHealthy ? "Healthy" : "Disease"}
                  </span>
                </div>

                <div>
                  <div className="row between small-text muted" style={{ marginBottom: "4px" }}>
                    <span>Confidence</span>
                    <strong>{Math.round(s.confidence)}%</strong>
                  </div>
                  <div className="meter">
                    <div style={{ width: `${Math.round(s.confidence)}%` }} />
                  </div>
                </div>

                <p className="small-text muted">{new Date(s.createdAt).toLocaleString()}</p>
                <p className="small-text">{s.summary}</p>

                {isExpanded && (
                  <div
                    style={{
                      borderTop: "1px solid var(--card-border)",
                      paddingTop: "10px",
                      fontSize: "0.86rem",
                    }}
                  >
                    {s.treatments?.length > 0 && (
                      <>
                        <strong>Recommended Treatments:</strong>
                        <ul style={{ marginTop: "4px" }}>
                          {s.treatments.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}

                {editing?.id === s._id ? (
                  <>
                    <textarea
                      rows={2}
                      placeholder="Add field notes..."
                      value={editing.notes}
                      onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                    />
                    <select
                      value={editing.plantId || ""}
                      onChange={(e) => setEditing({ ...editing, plantId: e.target.value })}
                    >
                      <option value="">No plant</option>
                      {plants.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <div className="row">
                      <button className="btn small" onClick={saveEdit}>
                        Save
                      </button>
                      <button className="btn small ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {s.notes && (
                      <p className="small-text">
                        <em>Notes:</em> {s.notes}
                      </p>
                    )}
                    <div className="row" style={{ marginTop: "auto" }}>
                      {s.treatments?.length > 0 && (
                        <button
                          className="btn small ghost"
                          onClick={() => setExpandedId(isExpanded ? null : s._id)}
                        >
                          {isExpanded ? "Hide Rx" : "View Rx"}
                        </button>
                      )}
                      <button
                        className="btn small ghost"
                        onClick={() =>
                          setEditing({
                            id: s._id,
                            notes: s.notes || "",
                            plantId: s.plantId || "",
                          })
                        }
                      >
                        Edit
                      </button>
                      <button className="btn small danger" onClick={() => remove(s._id)}>
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
