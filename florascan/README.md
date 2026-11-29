# FloraScan 🌿

Full-stack plant leaf disease diagnostic app built with **React + Vite**, **Hono (Cloudflare Workers / Node.js)**, **MongoDB Atlas**, and **Google Gemini Vision**.

See the root [README.md](../README.md) for full architecture, security hardening details, environment variable setup, and testing instructions.

## Quick Run

```bash
# Terminal 1 - Backend (http://127.0.0.1:8787)
cd server
npm install
node src/server.js

# Terminal 2 - Frontend (http://127.0.0.1:5173)
cd client
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

## Tests

```bash
cd server
node test-db.js
node --test test-security.js
```
