# Gemini API key — get it, add it, test it

The composer's **AI per-platform content generation** (Dialog #1) and **AI-suggested scheduling time** (Dialog #2) are powered by Google **Gemini** through the free Google AI Studio API. The backend calls Gemini's REST API directly with `fetch` (no extra npm package), so the only thing you need is an API key.

This guide walks you through getting a key, adding it to the app, and verifying it works.

---

## 1. Get a Gemini API key (free)

1. Open **Google AI Studio**: <https://aistudio.google.com/app/apikey>
2. Sign in with any Google account (a normal `@gmail.com` works — no GCP project needed).
3. Click **"Create API key"**.
   - If prompted to choose a project, pick the default Google AI Studio project (it creates one for you automatically).
4. A key starting with `AIza...` appears. **Copy it**.

That's it. The free tier is generous enough for development:

| Limit | Free tier |
| --- | --- |
| Requests per minute | 15 (gemini-2.0-flash) |
| Requests per day | 1,500 |
| Cost | $0 |

> For a class project / demo this is more than enough. You do **not** need to add a credit card.

---

## 2. Add the key to your `.env`

The backend reads `GEMINI_API_KEY` from the environment. The repo's `.env.example` already documents it.

1. In the **repo root** (where `docker-compose.yaml` lives), create or open your `.env` file (copy from the example if you don't have one):
   ```bash
   cp .env.example .env
   ```
2. Find this line:
   ```env
   GEMINI_API_KEY=""
   ```
3. Paste your key between the quotes:
   ```env
   GEMINI_API_KEY="AIzaSy...your-key-here..."
   ```
4. **Restart the backend** so it picks up the new variable:
   ```bash
   # from the repo root
   pnpm run dev:backend
   # or, if you run backend + frontend together:
   pnpm run dev
   ```
   The backend logs `Nest application successfully started` on `http://localhost:3000`.

> The key never leaves your machine — it's only used server-side. The frontend never sees it.

---

## 3. Test that it works

There are two ways to confirm the key is wired up.

### Quick smoke test (curl)

Replace `<TOKEN>` with a valid JWT from logging in, and `<POSTCARD_ID>` with any PostCard you own:

```bash
# 1. AI content generation (Dialog #1's backend call)
curl -X POST http://localhost:3000/api/postcards/<POSTCARD_ID>/generate-ai-content \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"platforms":["TWITTER","LINKEDIN","INSTAGRAM"]}'
```

You should get back a JSON object with one entry per platform:
```json
{
  "content": {
    "TWITTER": { "body": "🚀 Just shipped ...", "tags": ["webdev","buildinpublic"] },
    "LINKEDIN": { "body": "I'm excited to share ...", "tags": ["leadership","tech"] },
    "INSTAGRAM": { "body": "New build incoming ✨ ...", "tags": ["coding","devlife","..."] }
  }
}
```

### Full end-to-end test (in the UI)

1. Start backend + frontend (`pnpm run dev`).
2. Open the app, log in, go to **Compose**.
3. Fill in Title + Summary + Description, upload an image, select **3 platforms** (e.g. X, LinkedIn, Instagram).
4. Click **Publish**.
5. **Dialog #1** opens → click **"Generate unique content per platform with AI"** (the recommended option).
   - You'll see a spinner ("Writing unique copy for each platform…").
   - Within a few seconds the **Post Preview** panel on the right turns into a **vertical stack of 3 cards** — one per platform — each with its own AI-written copy + hashtags, each editable.
6. Tweak any card if you want, then the flow continues to **Dialog #2** → pick **"Use AI-suggested scheduling time"** and confirm.
7. The publish fans out — each platform gets its **own** AI copy (not the shared description).

---

## 4. If it's not working

| Symptom | Cause / fix |
| --- | --- |
| `GEMINI_API_KEY is not set...` in the dialog | The backend didn't load the key. Confirm it's in `.env` in the **repo root** and you **restarted** the backend. |
| `Gemini model "..." is not available` | Google retired the configured model (they deprecate old versions often — `gemini-2.0-flash` and `gemini-2.5-flash` are both gone). Set `GEMINI_MODEL="gemini-3.8-flash"` in `.env` and restart. |
| `Gemini API is not available from this server's region` | Google AI Studio is geo-blocked where the backend is running (common on cloud VMs in unsupported regions). Run the backend from a supported region, route it through a VPN/proxy, or use a Vertex AI key instead. |
| `Gemini error: API key not valid...` | The key is wrong/expired. Re-copy it from AI Studio. |
| `Gemini returned an empty response` | Transient — click the option again. The free tier can occasionally return empty under load. |
| `Could not reach the Gemini API` | Network/firewall is blocking `generativelanguage.googleapis.com`. |
| Dialog #1 "same content" works but "AI" never returns | The backend can't read your uploaded image from disk (the VLM stage degrades gracefully to text-only, so this shouldn't block you — but check `UPLOAD_DIRECTORY` if images are missing). |
| 429 / rate limit | You hit 15 RPM on the free tier. Wait a minute and retry. |

---

## 5. Leaving it disabled

If you don't add a key, the AI features are simply unavailable:

- **Dialog #1 → Option A** ("Generate unique content per platform with AI") returns a clear error: *"GEMINI_API_KEY is not set..."*
- **Option B** ("Use the same content for all platforms") still works — it skips AI entirely and publishes the shared Title/Description to every platform.
- **Dialog #2 → "Schedule yourself"** and **"Publish now"** still work; only the "AI-suggested time" option needs the key.

So the app is fully usable without a key — you just lose the AI per-platform copy and the AI scheduling suggestion.
