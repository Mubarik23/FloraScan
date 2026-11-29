# FloraScan 🌿 - Intelligent Plant Disease Detection & Foliar Pathology Platform

**Live App**: [https://flora-scan-liard.vercel.app](https://flora-scan-liard.vercel.app) | **API Server**: [https://florascan-api.mubarikbaloch887.workers.dev](https://florascan-api.mubarikbaloch887.workers.dev)

---

## 📌 Problem Statement

Smallholder farmers, home gardeners, and agricultural students often struggle to diagnose plant foliar diseases in their early stages. Conventional diagnosis requires specialized agronomic knowledge or laboratory culture testing, which is slow, expensive, and unavailable in many rural areas. Delayed treatment leads to widespread pathogen transmission, severe defoliation, and catastrophic crop loss.

**FloraScan** is a security-hardened, full-stack web platform where users can:
1. Create verified accounts with 6-digit email OTP verification, strong password guidance, and secure cookie sessions.
2. Register and manage their crops/plants with full CRUD support.
3. Photograph, drag-and-drop, or test sample plant leaves for instant AI pathology diagnosis.
4. Receive structured agronomic guidance: pathogen type, symptoms, organic/chemical treatments, and prevention measures.
5. Maintain a searchable history of leaf scans linked directly to their personal plant inventory.

---

## 💻 Tech Stack

| Layer | Technology | Role & Purpose |
| :--- | :--- | :--- |
| **Frontend** | **React 19 + Vite** | Responsive glassmorphic UI with Dark/Light theme, Canvas image downsampling, confidence gauge, and strong password generator. |
| **Routing** | **React Router DOM v7** | Protected routes, auth/OTP/password-reset flows, and stateful navigation. |
| **Backend API** | **Hono** | Lightweight web framework optimized for Cloudflare Workers and Node.js (`@hono/node-server`). |
| **Validation** | **Zod** | Server-side schema validation, email normalization, common-password rejection, and recursive NoSQL `$`-operator sanitization. |
| **Database** | **MongoDB Atlas** | Cloud NoSQL database with isolated collections (`users`, `plants`, `scans`, `sessions`, `password_resets`, `rate_limits`). |
| **Security & Auth** | **bcryptjs (cost 12) + JWT + Cookies** | 15-min access tokens + 7-day rotating refresh sessions in `httpOnly`, `Secure`, `SameSite=Strict` cookies, CSRF double-submit protection, rate limiting, account lockout, and Cloudflare Turnstile CAPTCHA. |
| **Email Service** | **Resend API** | Sends 6-digit signup verification OTPs and 15-min password reset links. |
| **AI Vision Engine** | **Google Gemini Vision** | Foliar pathology classification (`gemini-3.5-flash-lite` with automated multi-model fallback). |
| **Research Model** | **PyTorch (EfficientNet-B0)** | Custom-trained CNN (`plant_model_final_sl_rl.pth`, 4.05M parameters, 38 PlantVillage classes). |

---

## 📂 Project Architecture

```
plant disease detection Ai/
│
├── florascan/                         # Full-Stack Application
│   ├── client/                        # React Frontend
│   │   ├── public/samples/            # Quick-test sample leaf images
│   │   ├── src/
│   │   │   ├── pages/
│   │   │   │   ├── Auth.jsx           # Login, Signup, Email OTP, Forgot/Reset Password, Turnstile & Password Generator
│   │   │   │   ├── Plants.jsx         # My Plants inventory (Full CRUD + direct scan link)
│   │   │   │   ├── Scan.jsx           # 2-column AI scanner, sample picker, confidence gauge & tabbed Rx
│   │   │   │   └── History.jsx        # Scan history with stats bar, search, filter & expandable Rx (Full CRUD)
│   │   │   ├── App.jsx                # Protected routing, session bootstrap, Navbar & Dark/Light toggle
│   │   │   ├── api.js                 # Cookie-based fetch client with X-CSRF-Token & transparent token refresh
│   │   │   ├── index.css              # Modern botanical design system (Dark & Light modes)
│   │   │   └── main.jsx
│   │   ├── .env.example
│   │   ├── package.json
│   │   ├── vercel.json
│   │   └── vite.config.js
│   │
│   └── server/                        # Hono Backend API
│       ├── src/
│       │   ├── routes/
│       │   │   ├── auth.js            # /signup, /verify-email, /resend-otp, /login, /refresh, /logout, /forgot-password, /reset-password, /csrf, /me
│       │   │   ├── plants.js          # Full CRUD (/api/plants)
│       │   │   ├── scans.js           # Full CRUD (/api/scans)
│       │   │   └── ai.js              # POST /api/ai/diagnose
│       │   ├── middleware.js          # requireAuth, requireCsrf, MongoDB-backed rateLimit
│       │   ├── validate.js            # Zod schemas, common-password list & sanitizeMongo()
│       │   ├── index.js               # HTTPS redirect, secureHeaders, strict CORS, Mongo lifecycle & generic error handler
│       │   └── server.js              # Local Node.js server entry point
│       ├── .env.example
│       ├── package.json
│       ├── test-db.js                 # MongoDB connectivity check script
│       ├── test-security.js           # Automated security test suite (node --test)
│       └── wrangler.toml
│
├── plant_model_final_sl_rl.pth        # Trained PyTorch EfficientNet-B0 weights (16.5 MB)
├── classes.json                       # 38 plant disease class label definitions
├── run-florascan.bat                  # 1-Click Windows full-stack launcher
└── README.md
```

---

## 🔒 Security Architecture

- **Password Security**: Hashed with `bcryptjs` (cost factor 12), minimum 8 characters, rejects common passwords, generic `"Invalid email or password"` login error to prevent account enumeration.
- **Input Validation & NoSQL Safety**: All auth payloads validated server-side with `zod`; emails normalized (trim + lowercase); `sanitizeMongo()` strips `$`-operators and dotted keys recursively.
- **Sessions & Cookies**: 15-minute JWT `access_token` + 7-day rotating `refresh_token` stored in `httpOnly`, `Secure`, `SameSite=Strict` cookies (never `localStorage`). Logout revokes the session in MongoDB.
- **Abuse & CSRF Protection**: MongoDB-backed rate limiting (5 attempts / 15 min per IP and account), 15-minute account lockout + progressive delay after 5 failed logins, double-submit `X-CSRF-Token` validation, and Cloudflare Turnstile CAPTCHA on signup.
- **Account Recovery & Verification**: 6-digit SHA-256 hashed email OTPs (10-min TTL, max 5 attempts) and single-use SHA-256 hashed password reset tokens (15-min TTL) that invalidate all active sessions on reset.
- **Transport & Headers**: Production HTTPS redirect, `secureHeaders` (CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`), and strict `FRONTEND_URL` CORS with `credentials: true`.

---

## 🚀 Running the Project

### Method 1: 1-Click Launcher (Windows)
Double-click **`run-florascan.bat`** in the project root directory to launch both backend (`http://127.0.0.1:8787`) and frontend (`http://127.0.0.1:5173`).

### Method 2: Manual Terminal Startup

#### 1. Backend Server
```bash
cd florascan/server
npm install
node src/server.js
```

#### 2. Frontend Client
```bash
cd florascan/client
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

---

## 🧪 Testing

```bash
# 1. Verify MongoDB Atlas connection
cd florascan/server
node test-db.js

# 2. Run automated security tests (invalid input, duplicate signup, wrong password, rate limiting, expired token)
node --test test-security.js

# 3. Verify frontend production build
cd ../client
npm run build
```

---

## ⚙️ Environment Variables

Create **`florascan/server/.dev.vars`** (see `florascan/server/.env.example`, never commit secrets):

```env
MONGODB_URI=mongodb://<USER>:<PASSWORD>@<CLUSTER_HOSTS>/florascan?ssl=true&replicaSet=<REPLICA_SET>&authSource=admin&retryWrites=true&w=majority
JWT_SECRET=<YOUR_64_CHAR_RANDOM_SECRET>
GEMINI_API_KEY=<YOUR_GEMINI_API_KEY>
RESEND_API_KEY=<YOUR_RESEND_API_KEY>
EMAIL_FROM=FloraScan <onboarding@resend.dev>
TURNSTILE_SECRET_KEY=<YOUR_CLOUDFLARE_TURNSTILE_SECRET>
FRONTEND_URL=http://localhost:5173
NODE_ENV=development
```

Create **`florascan/client/.env`** (see `florascan/client/.env.example`):
```env
VITE_API_URL=http://127.0.0.1:8787
VITE_TURNSTILE_SITE_KEY=<YOUR_CLOUDFLARE_TURNSTILE_SITE_KEY>
```
