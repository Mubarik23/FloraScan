import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api.js";

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";

function generateStrongPassword(length = 14) {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*?";
  const all = upper + lower + digits + symbols;

  const pick = (chars) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return chars[arr[0] % chars.length];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));

  // Fisher-Yates shuffle using crypto random
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export default function Auth({ mode, onAuth }) {
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";
  const isReset = mode === "reset";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState("form"); // "form" | "verify"
  const [verifyEmail, setVerifyEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const turnstileRef = useRef(null);
  const widgetIdRef = useRef(null);

  useEffect(() => {
    setStep("form");
    setOtp("");
    setInfo("");
    setError("");
    setCooldown(0);
    setTurnstileToken("");
  }, [mode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Load Cloudflare Turnstile widget on signup if site key is configured
  useEffect(() => {
    if (!isSignup || !TURNSTILE_SITE_KEY || step !== "form") return;

    function renderWidget() {
      if (window.turnstile && turnstileRef.current && widgetIdRef.current === null) {
        widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => setTurnstileToken(token),
          "expired-callback": () => setTurnstileToken(""),
        });
      }
    }

    if (window.turnstile) {
      renderWidget();
    } else if (!document.getElementById("cf-turnstile-script")) {
      const s = document.createElement("script");
      s.id = "cf-turnstile-script";
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.defer = true;
      s.onload = renderWidget;
      document.head.appendChild(s);
    }

    return () => {
      if (window.turnstile && widgetIdRef.current !== null) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [isSignup, step]);

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  function handleSuggestPassword() {
    const suggested = generateStrongPassword();
    setForm((prev) => ({ ...prev, password: suggested }));
    setShowPassword(true);
    setError("");
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const payload = isSignup ? { ...form, turnstileToken } : { email: form.email, password: form.password };
      const data = await api(isSignup ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        body: payload,
      });

      if (data.requiresVerification) {
        setVerifyEmail(data.email || form.email.trim().toLowerCase());
        setInfo(data.message || "Enter the 6-digit code sent to your email.");
        setStep("verify");
        setCooldown(60);
        return;
      }

      onAuth?.(data.user);
      navigate("/scan");
    } catch (err) {
      if (err.data?.requiresVerification) {
        setVerifyEmail(err.data.email || form.email.trim().toLowerCase());
        setStep("verify");
        setError(err.message);
        return;
      }
      if (window.turnstile && widgetIdRef.current !== null) {
        window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken("");
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const data = await api("/api/auth/verify-email", {
        method: "POST",
        body: { email: verifyEmail, otp },
      });
      onAuth?.(data.user);
      navigate("/scan");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    if (cooldown > 0) return;
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const data = await api("/api/auth/resend-otp", {
        method: "POST",
        body: { email: verifyEmail },
      });
      setInfo(data.message || "A new verification code has been sent.");
      setCooldown(60);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function submitForgot(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const data = await api("/api/auth/forgot-password", {
        method: "POST",
        body: { email: form.email },
      });
      setInfo(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function submitReset(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const token = searchParams.get("token") || "";
      const data = await api("/api/auth/reset-password", {
        method: "POST",
        body: { token, password: form.password },
      });
      setInfo(data.message);
      setTimeout(() => navigate("/login"), 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (isForgot) {
    return (
      <div className="auth-wrap">
        <form className="card auth" onSubmit={submitForgot}>
          <h1>🌿 FloraScan</h1>
          <p className="muted">Reset your password</p>
          {error && <div className="alert">{error}</div>}
          {info && (
            <div className="alert" style={{ background: "#e3f4e5", color: "#1b5e20" }}>
              {info}
            </div>
          )}
          <input name="email" type="email" placeholder="Your email" value={form.email} onChange={change} />
          <button className="btn" disabled={loading}>
            {loading ? "Sending..." : "Send reset link"}
          </button>
          <p className="muted center">
            <Link to="/login">Back to login</Link>
          </p>
        </form>
      </div>
    );
  }

  if (isReset) {
    return (
      <div className="auth-wrap">
        <form className="card auth" onSubmit={submitReset}>
          <h1>🌿 FloraScan</h1>
          <p className="muted">Choose a new password</p>
          {error && <div className="alert">{error}</div>}
          {info && (
            <div className="alert" style={{ background: "#e3f4e5", color: "#1b5e20" }}>
              {info}
            </div>
          )}
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              placeholder="New password (min 8 characters)"
              value={form.password}
              onChange={change}
            />
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setShowPassword((s) => !s)}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          <div className="row between">
            <span className="muted small-text">Use 8+ chars with letters, numbers & symbols.</span>
            <button type="button" className="btn small ghost" onClick={handleSuggestPassword}>
              Suggest password
            </button>
          </div>
          <button className="btn" disabled={loading}>
            {loading ? "Updating..." : "Reset password"}
          </button>
          <p className="muted center">
            <Link to="/login">Back to login</Link>
          </p>
        </form>
      </div>
    );
  }

  if (step === "verify") {
    return (
      <div className="auth-wrap">
        <form className="card auth" onSubmit={verifyCode}>
          <h1>🌿 FloraScan</h1>
          <p className="muted">Verify your email address</p>
          <p className="small-text muted">
            Enter the 6-digit security code sent to <strong>{verifyEmail}</strong>
          </p>
          {error && <div className="alert">{error}</div>}
          {info && (
            <div className="alert" style={{ background: "#e3f4e5", color: "#1b5e20" }}>
              {info}
            </div>
          )}
          <input
            name="otp"
            inputMode="numeric"
            maxLength={6}
            placeholder="6-digit code (e.g. 123456)"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            style={{ textAlign: "center", letterSpacing: "6px", fontSize: "1.2rem", fontWeight: 700 }}
          />
          <button className="btn" disabled={loading || otp.length !== 6}>
            {loading ? "Verifying..." : "Verify & Continue"}
          </button>
          <div className="row between">
            <button
              type="button"
              className="btn small ghost"
              disabled={loading || cooldown > 0}
              onClick={resendCode}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setStep("form");
                setOtp("");
                setError("");
                setInfo("");
              }}
            >
              Change email
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <form className="card auth" onSubmit={submit}>
        <h1>🌿 FloraScan</h1>
        <p className="muted">{isSignup ? "Create your account" : "Welcome back"}</p>
        {error && <div className="alert">{error}</div>}
        {isSignup && (
          <input name="name" placeholder="Your name" value={form.name} onChange={change} />
        )}
        <input name="email" type="email" placeholder="Email" value={form.email} onChange={change} />
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            placeholder={isSignup ? "Password (min 8 characters)" : "Password"}
            value={form.password}
            onChange={change}
          />
          <button
            type="button"
            className="btn small ghost"
            onClick={() => setShowPassword((s) => !s)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        {isSignup && (
          <div className="row between">
            <span className="muted small-text">Use 8+ chars with letters, numbers & symbols.</span>
            <button type="button" className="btn small ghost" onClick={handleSuggestPassword}>
              Suggest password
            </button>
          </div>
        )}
        {isSignup && TURNSTILE_SITE_KEY && (
          <div ref={turnstileRef} style={{ display: "flex", justifyContent: "center" }} />
        )}
        <button className="btn" disabled={loading || (isSignup && TURNSTILE_SITE_KEY && !turnstileToken)}>
          {loading ? "Please wait..." : isSignup ? "Sign up" : "Log in"}
        </button>
        {!isSignup && (
          <p className="muted center small-text">
            <Link to="/forgot-password">Forgot password?</Link>
          </p>
        )}
        <p className="muted center">
          {isSignup ? (
            <>Already registered? <Link to="/login">Log in</Link></>
          ) : (
            <>New here? <Link to="/signup">Create an account</Link></>
          )}
        </p>
      </form>
    </div>
  );
}
