# NetAmplify Bot — a 1 MB installable PWA

A tiny chat-style app that is just a **skin over your NetAmplify API**. The user
enters their NetAmplify API key (`na_…`), picks platforms, writes a post, chooses
*same content everywhere* or *AI-generate per platform*, and publishes now or on
a schedule. **No business logic lives in the app** — every action is an HTTP call
to `/api/public/v1/*` on your backend, authenticated with `Authorization: Bearer na_…`.

Total size: **~40 KB** (5 static files, no framework, no build step, no
node_modules). Installs to the phone home screen like a native app.

---

## What's in here

| File | Purpose |
|---|---|
| `index.html` | The whole app — chat UI + logic, inline CSS + JS |
| `manifest.json` | Makes it installable (Add to Home Screen) |
| `sw.js` | Service worker — caches the shell for offline use; never caches API |
| `icon-192.png` / `icon-512.png` | App icons (maskable) |

---

## ⚠️ You MUST apply the backend patch first

Today your public API (API-key auth, `/api/public/v1/*`) only exposes
**publish** + **list/get posts**. The things this bot needs — **create a post**,
**AI-generate per-platform copy**, and **list connected platforms** — only exist
behind JWT auth (the dashboard). The included patch adds 4 thin API-key endpoints
that reuse the exact same services the dashboard uses:

```
GET  /api/public/v1/connections                     → your connected platforms
GET  /api/public/v1/postcards?page&pageSize         → your postcards
POST /api/public/v1/postcards                        → create a post (title/summary/description)
POST /api/public/v1/postcards/:id/generate-ai-content → { content: { <Platform>: {title, body, tags} } }
```

### Apply the patch (in your NetAmplify repo)

```bash
cd /path/to/NetAmplify
git apply 0001-public-api-postcards-ai-connections.patch
# Or just copy the two changed files over:
#   apps/backend/src/services/api-keys/public-api.controller.ts
#   apps/backend/src/services/api-keys/api-keys.module.ts
```

Then restart the backend (`pnpm --filter netamplify-backend start:dev` or your
docker-compose). The patch is **additive** — it touches nothing the dashboard
uses, only adds new routes under the existing `ApiKeyAuthGuard`.

### Create an API key

In the NetAmplify dashboard → **Settings → API keys → Create**. The raw token
(starts with `na_`) is shown **once**. Copy it — that's what you paste into the bot.

---

## CORS — the one setting people forget

The backend only allows specific origins (`FRONTEND_URL`, `MAIN_URL`,
`PUBLIC_APP_URL`, ngrok). The bot is served from a *different* origin, so you
must tell the backend to allow it. Set on the backend:

```bash
# if the bot is at https://bot.netamplify.com
PUBLIC_APP_URL=https://bot.netamplify.com
```

For local testing on `http://localhost:8080`, either set
`PUBLIC_APP_URL=http://localhost:8080` or add localhost to the allowed origins.

---

## Run / deploy the bot

### Local test (2 minutes)
```bash
cd netamplify-pwa
python3 -m http.server 8080
# phone or desktop Chrome → http://localhost:8080
```
`localhost` is treated as a secure context, so the service worker + "Install
app" both work. On Android Chrome: menu → **Install app**. On iOS Safari: Share →
**Add to Home Screen**.

### Production (free)
Upload the 5 files to any static host — **Vercel / Netlify / Cloudflare Pages /
GitHub Pages** (all free). You get HTTPS automatically (required for install +
service worker on non-localhost). Then set `PUBLIC_APP_URL` on the backend to
that HTTPS origin.

> Mixed content: if the backend is on `http://localhost:3000` and the bot is on
> `https://…`, the browser blocks the calls. For production, point the bot at
> your backend's **HTTPS** URL.

---

## Using the bot

1. Open the app → enter your **API key** (`na_…`) and **backend URL** → **Connect**.
2. It lists your **connected platforms** (only ACTIVE ones). If empty, connect a
   platform in the dashboard first, then ⚙ → Refresh.
3. **✎ New post** → title → one-line summary → full caption → pick platforms →
   **Same content everywhere** *or* **AI-generate per platform** → **Post now**
   *or* **Schedule** → done.
4. Each result shows per-platform status chips:
   `QUEUED` (waiting for scheduled time) · `SUCCESS` (live, with an open link) ·
   `SKIPPED` (e.g. X monthly quota used) · `FAILED` (with the error).
5. **⏱ History** shows your last 20 posts.

---

## How the two "content modes" map to your API

| Mode | What the bot sends to `POST /api/public/v1/postcards/:id/publish` |
|---|---|
| **Same content everywhere** | `{ platforms: [{ platform }] }` — no `aiContent`, so the worker uses the shared PostCard title/summary/description on every platform. |
| **AI-generate per platform** | First calls `generate-ai-content` to get `{ <Platform>: {title, body, tags} }`, then sends `{ platforms: [{ platform, aiContent: {title, body, tags} }] }` — each target publishes its own AI copy. |

This is exactly the Dialog #1 → Option A flow your dashboard already uses; the
bot just drives it from chat instead of the web UI.

---

## Limitations (honest)

- **Text-only posts** — the upload endpoint (`/api/upload`) is JWT-only, so the
  bot can't attach images/videos yet. AI generation still works (it generates
  from title/summary/description). Adding an API-key upload endpoint is a small
  follow-up if you want media from the bot.
- **AI generation uses your configured AI credits** (Z.ai GLM-4 / Gemini). If
  those aren't configured on the backend, AI mode returns an error; same-content
  mode still works.
- **Idempotency**: each publish sends a fresh `requestId`, so a network blip
  mid-publish won't double-post on retry.
