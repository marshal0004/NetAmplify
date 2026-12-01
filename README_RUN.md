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
- NOT verified here (no Postgres/Redis in this sandbox): the real backend
  running with the new endpoints. First run needs: `pnpm install`,
  `prisma generate` + migrate, then run the existing vitest suite
  (`pnpm run test`, baseline 604 passing) — nothing existing was weakened,
  and no new test files were added per instructions.

## Rollback

Each milestone is one commit on top of `a205ce8` — `git revert <sha>` or
`git reset --hard a205ce8` returns to the pre-M1 state exactly.
