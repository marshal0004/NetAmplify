# PWA Setup — Run & Test the NetAmplify Bot Locally

`apps/pwa-bot` is a ~40 KB installable PWA ("NetAmplify Bot") — a chat-style
remote control that carries **zero AI keys and zero business logic**. Every
action is an HTTP call to `/api/public/v1/*` on your NetAmplify backend with
`Authorization: Bearer na_…`, and NetAmplify's own configured keys (Z.ai GLM-4V
vision, Gemini, S3/Supabase storage) do all the real work.

This version adds, on top of the earlier PR #2 endpoints:

| New endpoint (API-key auth) | What it does |
|---|---|
| `POST /api/public/v1/uploads` | Multipart image/video upload — same 50MB multer pipeline + storage provider as the dashboard's `POST /api/upload`, but authorized with the `na_` key |
| `POST /api/public/v1/ai/vision` | Send `{ "imageUrl": … }` → NetAmplify's VLM (Z.ai GLM-4.6V-Flash) returns a description — feeds AI caption generation |
| `DELETE /api/public/v1/posts/:id` | Cancel a scheduled post |
| `GET /api/public/v1/posts?status=QUEUED` | Scheduled queue (also `status=SUCCESS` for history) |

And the PWA UI now has: **Step 4 media attach (images + videos)**, **🔍 Scan
image with AI**, **⏱ Scheduled tab with Cancel**, **🕓 published History**, and
**connected accounts** in Settings.

---

## 1. Start the backend

```bash
cd NetAmplify
pnpm install
```

Add to your backend `.env` (allows the PWA origin to call the API cross-origin):

```env
PWA_URL=http://localhost:8080
```

Then start it:

```bash
pnpm --filter netamplify-backend start:dev
# backend listens on http://localhost:3000
```

Make sure these already work in your existing setup (they were already needed
by the dashboard): database, `ZAI_API_KEY` (vision + AI), `GEMINI_API_KEY`
(AI captions), and either `STORAGE_PROVIDER=local` or your S3/Supabase config.

## 2. Start the PWA

The PWA is plain static files — any static server works:

```bash
cd apps/pwa-bot
npx serve -l 8080 .
# or: python3 -m http.server 8080
```

Open **http://localhost:8080** in your phone browser (same Wi-Fi → use your
laptop's LAN IP, e.g. `http://192.168.x.x:8080`) or in a desktop browser with
mobile emulation (Chrome DevTools → device toolbar). On a phone:
browser menu → **Add to Home screen** → the NetAmplify icon installs like an app.

> To test from your phone over ngrok instead: serve the PWA and open it through
> the same ngrok tunnel style you use for the dashboard — the backend CORS
> already allows any `*.ngrok-free.dev/app` origin.

## 3. Connect

1. In the NetAmplify **dashboard**, go to **Settings → API keys** and create a
   key (starts with `na_`).
2. In the PWA, enter the key + backend URL (`http://localhost:3000` from the
   same machine, or `http://<laptop-LAN-IP>:3000` from your phone) → **Connect**.
3. The header turns green and shows how many connected platforms it found.

## 4. Full flow test

1. **✎ New post** → title → summary → description.
2. **Step 4 — media (optional)**:
   - **📎 Attach image / video** → uploads to *your* backend (your storage keys)
     → chip appears. Attach more if you want.
   - For an image: **🔍 Scan image with AI** → the VLM description appears →
     **➕ Add to description** appends it. (AI captioning also sees the image
     automatically.)
   - **Continue ▸**.
3. **Pick platforms** → tap the connected platforms → Continue.
4. **Content mode** → *Same everywhere* or *AI-generate per platform*
   (AI takes ~15–40s; with an image attached the VLM stage runs first).
5. **Timing** → *Post now* or *Schedule for later* (datetime picker).
6. Result bubble shows per-platform chips: SUCCESS / QUEUED / FAILED / SKIPPED.
7. **⏱ Scheduled** → see queued posts → **✖ Cancel** stops one before it fires.
   **🕓 History** → published archive. **⚙ Settings** → connected accounts,
   change/disconnect key.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Network error — is the backend running…` | Backend not started, or wrong URL. From a phone use the laptop's LAN IP, not `localhost`. |
| CORS error in console | Add `PWA_URL=http://localhost:8080` (or your PWA origin) to the backend `.env` and restart the backend. |
| `Invalid API key` / 401 | Key doesn't start with `na_` or was revoked — create a fresh one in Settings → API keys. |
| Upload 413 | File > 50MB (`MAX_UPLOAD_SIZE_MB` env can raise it). |
| Scan failed: `PLATFORM_NOT_CONFIGURED` | `ZAI_API_KEY` missing in the backend `.env`, or the media URL isn't publicly reachable (use S3 storage provider, or ngrok for local `/uploads`). |
| AI generation failed | Check `GEMINI_API_KEY` (writer) + `ZAI_API_KEY` (vision/fallback) in the backend `.env`. |
| Stale old UI after update | The service worker auto-refreshes (cache bumped to v2); hard-refresh once if needed. |
| Video upload socket hang-up | Already fixed on `main` (proxy timeout commit 54ada2d) — pull latest. |

## Security model

- The PWA stores only your `na_` key in localStorage and sends it only to your
  backend URL.
- It never sees LLM keys, S3 keys, or OAuth tokens — all of that stays in the
  NetAmplify backend, which does every AI/storage/platform call server-side.
- Revoke the key any time in the dashboard; then tap ⚙ → Disconnect in the PWA.
