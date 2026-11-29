function resolveApiBase() {
  const configured = import.meta.env.VITE_API_URL || "http://127.0.0.1:8787";
  // Keep localhost vs 127.0.0.1 aligned with browser hostname so SameSite=Strict cookies work in local dev
  if (typeof window !== "undefined") {
    try {
      const u = new URL(configured);
      if (
        (u.hostname === "127.0.0.1" || u.hostname === "localhost") &&
        (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
      ) {
        u.hostname = window.location.hostname;
        return u.toString().replace(/\/$/, "");
      }
    } catch {
      // ignore invalid URL
    }
  }
  return configured;
}

const API = resolveApiBase();

function getCookie(name) {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : "";
}

let refreshPromise = null;

async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = fetch(API + "/api/auth/refresh", {
      method: "POST",
      credentials: "include",
    }).finally(() => {
      refreshPromise = null;
    });
  }
  const res = await refreshPromise;
  return res.ok;
}

export async function api(path, { method = "GET", body, _retried = false } = {}) {
  const upperMethod = method.toUpperCase();
  const csrf = upperMethod !== "GET" ? getCookie("csrf_token") : "";

  let res;
  try {
    res = await fetch(API + path, {
      method: upperMethod,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(
      `Cannot connect to backend server (${API}). Please make sure your backend is running.`
    );
  }

  // Transparently refresh expired short-lived access token once
  if (res.status === 401 && !_retried && !path.startsWith("/api/auth/")) {
    const ok = await refreshSession();
    if (ok) {
      return api(path, { method, body, _retried: true });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Request failed");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
