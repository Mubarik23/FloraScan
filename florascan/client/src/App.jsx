import { useEffect, useState } from "react";
import { Routes, Route, Navigate, NavLink, useNavigate } from "react-router-dom";
import Auth from "./pages/Auth.jsx";
import Plants from "./pages/Plants.jsx";
import Scan from "./pages/Scan.jsx";
import History from "./pages/History.jsx";
import { api } from "./api.js";

function Navbar({ user, onLogout, theme, onToggleTheme }) {
  const navigate = useNavigate();

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore network errors during logout
    }
    onLogout();
    navigate("/login");
  }

  return (
    <header className="nav">
      <NavLink to="/scan" className="brand">
        <span className="brand-badge">🌿</span>
        <span>FloraScan</span>
      </NavLink>
      <nav>
        <NavLink to="/scan">Scan Leaf</NavLink>
        <NavLink to="/plants">My Plants</NavLink>
        <NavLink to="/history">History</NavLink>
      </nav>
      <div className="nav-right">
        <button
          type="button"
          className="btn small ghost"
          onClick={onToggleTheme}
          title="Toggle Dark / Light Mode"
        >
          {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
        </button>
        <span className="user-pill">👤 {user?.name}</span>
        <button className="btn small ghost" onClick={logout}>
          Logout
        </button>
      </div>
    </header>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem("florascan-theme") || "dark");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("florascan-theme", theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    api("/api/auth/csrf")
      .then(() => api("/api/auth/me"))
      .then((u) => {
        if (active) setUser(u);
      })
      .catch(async () => {
        try {
          const data = await api("/api/auth/refresh", { method: "POST" });
          if (active) setUser(data.user);
        } catch {
          if (active) setUser(null);
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  if (checking) {
    return (
      <div className="auth-wrap">
        <div className="card auth center">
          <div className="auth-logo" style={{ justifyContent: "center" }}>
            <span className="brand-badge">🌿</span>
            <span>FloraScan</span>
          </div>
          <p className="muted">Restoring your secure session...</p>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Auth mode="login" onAuth={setUser} />} />
      <Route path="/signup" element={<Auth mode="signup" onAuth={setUser} />} />
      <Route path="/forgot-password" element={<Auth mode="forgot" onAuth={setUser} />} />
      <Route path="/reset-password" element={<Auth mode="reset" onAuth={setUser} />} />
      <Route
        path="/*"
        element={
          user ? (
            <>
              <Navbar
                user={user}
                onLogout={() => setUser(null)}
                theme={theme}
                onToggleTheme={toggleTheme}
              />
              <main className="container">
                <Routes>
                  <Route path="/scan" element={<Scan />} />
                  <Route path="/plants" element={<Plants />} />
                  <Route path="/history" element={<History />} />
                  <Route path="*" element={<Navigate to="/scan" replace />} />
                </Routes>
              </main>
            </>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}
