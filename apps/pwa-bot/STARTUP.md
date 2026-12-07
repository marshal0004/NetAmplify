# NetAmplify Bot — Start, Connect & Test Guide

A 40 KB installable PWA (Progressive Web App) that is **just a chat skin over
your NetAmplify API**. You enter your NetAmplify API key, pick platforms, write a
post, choose *same content everywhere* or *AI-generate per platform*, and publish
now or on a schedule. No business logic lives in the app — every action is an
HTTP call to `/api/public/v1/*` on your backend, authenticated with
`Authorization: Bearer na_…`.

This guide assumes you have already merged the branch that adds the 4 public-API
endpoints (`connections`, `postcards` list/create, `generate-ai-content`) — see
the "Backend prerequisites" section below to check.

---

## 0. Backend prerequisites (do these first, on the machine running NetAmplify)

The bot needs four things from your backend before it can do anything useful.

### a) Apply the public-API patch and restart the backend

The patch in this PR adds these API-key endpoints (they reuse the exact same
services the dashboard uses, just under `ApiKeyAuthGuard` instead of JWT):

```
GET  /api/public/v1/connections                      → your connected platforms
GET  /api/public/v1/postcards?page&pageSize          → your postcards
POST /api/public/v1/postcards                         → create a post
POST /api/public/v1/postcards/:id/generate-ai-content → AI copy per platform
POST /api/public/v1/postcards/:id/publish             → publish (already existed)
GET  /api/public/v1/posts                             → your posts (already existed)
```

After merging, restart the backend:

```bash
pnpm install
pnpm --filter netamplify-backend start:dev     # or: docker compose up backend
```

### b) Create an API key

In the NetAmplify dashboard → **Settings → API keys → Create**. The raw token
(starts with `na_`) is shown **once**. Copy it — that is what you paste into the
bot. (If you lose it, revoke and create a new one.)

### c) Connect at least one platform

In the dashboard → **Connections**, connect at least one platform (Instagram,
YouTube, LinkedIn, X, etc.) with status **ACTIVE**. The bot only shows platforms
that have an ACTIVE connection.

### d) CORS — the one setting people forget

The backend only allows specific origins. The bot is served from a *different*
origin, so you must allow it. Set on the backend:

```bash
# local test (bot served on http://localhost:8080)
PUBLIC_APP_URL=http://localhost:8080

# production (bot hosted on https://bot.netamplify.com)
PUBLIC_APP_URL=https://bot.netamplify.com
```

Then restart the backend. Without this, the browser blocks every call with a
CORS error and the bot shows "Couldn't connect".

> **Mixed content:** if the bot is on `https://…` and the backend is on
> `http://localhost:3000`, the browser blocks the calls. For production, point
> the bot at your backend's **HTTPS** URL.

---

## 1. Start the bot app

The bot is 5 static files in `apps/pwa-bot/` — no build step, no node_modules.

### Local test (2 minutes)

```bash
cd apps/pwa-bot
python3 -m http.server 8080
```

Open **http://localhost:8080** in:
- **Chrome (Android)** → menu → **Install app** → icon on home screen.
- **Safari (iOS)** → Share → **Add to Home Screen**.
- **Chrome / Edge (desktop)** → install icon in the address bar.

`localhost` is treated as a secure context, so the service worker + install both
work. Once installed, it opens full-screen like a native app.

### Production (free, HTTPS)

Upload the 5 files (`index.html`, `manifest.json`, `sw.js`, `icon-192.png`,
`icon-512.png`) to any static host — **Vercel / Netlify / Cloudflare Pages /
GitHub Pages**. You get HTTPS automatically (required for install + service
worker on non-localhost). Then set `PUBLIC_APP_URL` on the backend to that HTTPS
origin.

> A fast GitHub Pages option: push the 5 files to a `gh-pages` branch, enable
> Pages in repo settings → the bot is live at
> `https://marshal0004.github.io/NetAmplify/` (set that as `PUBLIC_APP_URL`).

---

## 2. Connect the bot to your backend

1. Open the app → the **Connect to NetAmplify** card appears.
2. **API key** → paste your `na_…` key.
3. **Backend URL** → `http://localhost:3000` for local dev, or your deployed
   backend HTTPS URL for production.
4. Tap **Connect**.

You should see the status bar flip to **"N platforms"** (green). If it says
"no platforms", connect a platform in the dashboard first, then ⚙ →
**Refresh platforms**. If it says "connection failed", check the API key, the
backend URL, and the CORS (`PUBLIC_APP_URL`) setting.

Your key is stored only on this device (`localStorage`) and is sent only to your
NetAmplify backend.

---

## 3. Test posting — three walks

Tap **✎ New post**. The bot guides you through 4 steps:
content → platforms → copy mode → timing.

### Test A — same content, post now (the simplest end-to-end test)

1. **Title**: `Testing the bot`
2. **Summary**: `first post from the PWA`
3. **Description**: `This is a test post from the NetAmplify Bot PWA.`
4. **Pick platforms**: tap one platform (e.g. Instagram) → **Continue ▸**
5. **Content mode**: **Same content everywhere**
6. **Timing**: **Post now**
7. You should see **Published ✓** with a chip per platform:
   `SUCCESS` (live, with an **open ↗** link) · `QUEUED` · `SKIPPED` · `FAILED`.

**Verify it really posted:** open the platform (or the **open ↗** link), or in
the bot tap **⏱ History** — your post appears with its status.

### Test B — AI-generate unique copy per platform

1. New post → title / summary / description as above.
2. Pick **2–3 platforms** → Continue.
3. Content mode: **AI-generate per platform**.
4. The bot calls `generate-ai-content` (takes 15–40 s) and shows a preview card
   per platform with its own AI-written **title**, **body**, and **tags**.
5. Review → **Use this & continue ▸** (or **Regenerate** to try again).
6. Timing: Post now.
7. Result: each platform got its own AI copy. Check the **open ↗** links.

> AI generation uses your configured AI credits (Z.ai GLM-4 / Gemini). If those
> aren't configured on the backend, AI mode returns an error — same-content mode
> still works.

### Test C — schedule for later

1. New post → content → pick a platform → same content.
2. Timing: **Schedule for later** → pick a date/time (your local timezone) →
   **Schedule & publish ▸**.
3. Result: **Scheduled ✓** with the time, and the target shows `QUEUED`.
4. The backend's BullMQ worker publishes it at the scheduled time. Watch the
   platform at that time, or poll **⏱ History** (the chip flips QUEUED → SUCCESS).

---

## 4. What each status chip means

| Chip | Meaning |
|---|---|
| `QUEUED` | Waiting for the scheduled time (or worker pick-up). |
| `SUCCESS` | Live. An **open ↗** link appears next to it. |
| `SKIPPED` | Not posted — e.g. X monthly quota used (shown in the chip). |
| `FAILED` | The platform rejected it — the error is shown in the chip. |

---

## 5. Troubleshooting

| Symptom | Fix |
|---|---|
| "Couldn't connect: … CORS" | Set `PUBLIC_APP_URL` on the backend to the bot's origin, restart backend. |
| "no active platform connections" | Connect a platform in the dashboard → ⚙ → Refresh platforms. |
| "Invalid API key" | Key must start with `na_`. Recreate it in Settings → API keys. |
| "Network error — is the backend running?" | Wrong Backend URL, or backend down, or mixed-content (HTTPS bot → HTTP backend). |
| AI mode errors | Configure Z.ai/Gemini keys on the backend; same-content mode still works. |
| App shows old version after an update | Hard-refresh once (the service worker network-first strategy updates on next load; or ⚙ → Disconnect → reconnect). |
| "Post now" does nothing | Check the browser console — usually a CORS or mixed-content block on the publish call. |

---

## 6. How the two content modes map to your API

| Mode | Body sent to `POST /api/public/v1/postcards/:id/publish` |
|---|---|
| **Same content everywhere** | `{ platforms: [{ platform }] }` — no `aiContent`, worker uses the shared PostCard title/summary/description. |
| **AI-generate per platform** | `{ platforms: [{ platform, aiContent: { title, body, tags } }] }` — each target publishes its own AI copy. |

Each publish sends a fresh `requestId`, so a network blip mid-publish won't
double-post on retry.

---

## 7. Files

| File | Purpose |
|---|---|
| `index.html` | The whole app — chat UI + logic, inline CSS + JS (~26 KB) |
| `manifest.json` | Makes it installable (Add to Home Screen) |
| `sw.js` | Service worker — network-first HTML, cache assets, never caches API |
| `icon-192.png` / `icon-512.png` | App icons (maskable) |
| `README.md` | Short overview + deploy notes |

Total: ~40 KB. No framework, no build step, no node_modules.
