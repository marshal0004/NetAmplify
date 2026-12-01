# NetAmplify — apps/web (Next.js App Router) run guide

## What this is

`apps/web` is the new Next.js App Router frontend, built by porting real code
from Postiz (layout/shell/theme/calendar/editor/provider-previews) and
Postflare (PostRow/PostDrawer/PostsPage) per the approved milestone plan —
NOT a rewrite. Every adaptation is logged in `ADAPTATIONS.md`.

Milestones landed (one commit each):
- M1 foundation — Postiz theme tokens, dark/light toggle, auth, app shell
- M2 — Postiz-styled Select/Input + Connections page (10 platforms)
- M3 — Postiz calendar (month/week/day/list, drag-reschedule) + dashboard
- M4 — History page + PostDrawer with per-platform publish timeline
- M5 — TipTap composer + per-platform previews
- M6 — color-coded tags UI  •  M7 — analytics on real data  •  M8 — admin panel
- Backend (additive, commit 951176b): posts reschedule/cancel, tags CRUD,
  admin users, User.role — no existing behavior touched.

## The platform rule (user-fixed)

ONLY these 10 platforms exist anywhere in apps/web — enforced by the registry
`src/lib/platforms.ts`:
LinkedIn, Discord, Dev.to, Telegram, Bluesky, X (Twitter), Facebook,
Instagram, YouTube, Threads. X = `TWITTER` (OAuth) or `TWITTER_COOKIE`
(Auto-Capture), shown as ONE row in the UI.

## Run it (requires Postgres + Redis, Node 22)

```bash
# 1. workspace install
pnpm install

# 2. prisma client (schema gained Role/Tag/PostCardTag + Post.scheduledAt)
pnpm run prisma-generate
pnpm dlx prisma@6.5.0 migrate dev --name role-tags-schedule \
  --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma

# 3. backend (NestJS, port 3000)
pnpm run dev:backend

# 4. web app (Next.js, port 4200)
cd apps/web && pnpm dev
# → http://localhost:4200  (login with your NetAmplify account)
```

`NEXT_PUBLIC_BACKEND_URL` overrides the backend URL (default
`http://localhost:3000`).

## Preview mirror

The sandbox preview at `/home/z/my-project` mirrors this UI with a dev-only
SQLite data layer (same 10 platforms, seeded to the real connection states:
9 connected + Threads not connected, X via Auto-Capture) so the flow can be
clicked through without Postgres. The preview is NOT the deliverable — the
commits in this repo are.

## Verified vs not

- Verified in-repo: `tsc --noEmit` clean and `next build` passes for every
  milestone commit (enforced per milestone before each commit).
- Verified in the preview: login → dashboard/calendar/posts/tags/analytics/
  connections/composer flows (agent-browser walkthrough).

**FULL LIVE VERIFICATION (2026-12-01, commit series end)** — the real backend
was booted on real Postgres 19 + Redis 7.2 (userland binaries, no Docker) and
every one of the 43 mapped endpoints was exercised with real HTTP:

- Auth: signup 201 / 409 EMAIL_TAKEN / 400 validation · login 200 / 401 ·
  me 200 / 401 · logout 204 · reset-request 204 · reset-confirm 400 ·
  account-delete 204 (+ cascade verified: login-after-delete → 401).
- Connections: list 200 · devto-connect 401 with the REAL platform error ·
  twitter-cookie connect 201 · delete 204/404 · cookies 404/400 ·
  auto-capture validation 400s · oauth start 401/404 · callback 302 redirect.
- Postcards: create 201 · list/get/patch 200 · delete 204 · 404s · preview 200.
- Tags: create 201 · duplicate 409 · invalid color 400 · patch 200 ·
  attach 201 · detach 204 · delete 204 (delete detaches cascade).
- Admin: 401 (no token) / 403 (USER role) / 200 (ADMIN, no passwordHash leak).
- Upload/media: upload 200 (+ static file 200) · list 200 · delete 204.
- Publish: immediate publish → BullMQ worker → real upstream call → clean
  FAILED with real error + attempts counter · retry 200 (QUEUED → FAILED,
  attempts 2) · scheduled publish → delayed job + `Post.scheduledAt` persisted
  (bug found & fixed: it stored NULL) · reschedule 200/400/404 · cancel 204.
- Real browser (agent-browser) on the real stack: login → dashboard (honest
  0/10 platforms), Connections (exactly the 10 approved platforms), calendar,
  history filters, tag create/edit-color/delete with confirm dialog, analytics
  empty state, admin user list, theme toggle (body class + `mode` cookie) —
  zero console errors.
- Full vitest suite: **605/605 passing** (604 baseline + 1 new fallback test).
  4 previously-failing tests were found stale or outdated and fixed — see
  ADAPTATIONS.md "Live verification fixes" for each.

Known issue (pre-existing, not from this work): `apps/frontend`'s
`lint` script is broken on main (`--ext` flag removed in ESLint 9 flat-config
mode + no local eslint config resolvable). Untouched by these commits.

## Rollback

Each milestone is one commit on top of `a205ce8` — `git revert <sha>` or
`git reset --hard a205ce8` returns to the pre-M1 state exactly.
