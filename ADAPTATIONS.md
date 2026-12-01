# NetAmplify Phase 2 — Adaptation Log

One line per adaptation: `file | line | what | why`

Only allowed adaptations (per copy_policy):
- Import paths / alias changes
- next/navigation, next/link, next/image replacements; removal of Next-only server APIs NetAmplify doesn't use
- Replacing data layer (SWR hooks, API client, auth cookies) with NetAmplify's real API endpoints
- Type changes forced by NetAmplify's schema
- Dependency installs required by the copied code

Anything outside this list needs a written reason here.

---

## M0 — Baseline
(no adaptations yet — read-only analysis)

## M1 — Foundation
apps/web/tailwind.config.cjs | - | Copied verbatim from Postiz apps/frontend/tailwind.config.cjs | content path ['./src/**', '../../libraries/**'] already correct for apps/web
apps/web/src/app/globals.css | 1-278 | Ported Postiz colors.scss verbatim + added Tailwind 4 @import/@config/@custom-variant header + body base layer | Tailwind 4 CSS-first requires @config to load legacy JS config; @custom-variant needed because Tailwind 4 ignores darkMode:'class' from JS config
apps/web/src/app/layout.tsx | - | Simplified from Postiz (app)/layout.tsx | Removed Sentry, CopilotKit, Plausible, VariableContext, LayoutContext, i18n, UtmSaver, FacebookPixel, GTM — NetAmplify doesn't have these. Kept: dark class on body, globals.css import, font family
apps/web/src/lib/api.ts | - | New file (not ported) | Postiz uses a custom `load` fetcher + SWR; NetAmplify's NestJS backend has a different API contract (JWT in response body, not httpOnly cookie)
apps/web/src/lib/auth.tsx | - | New file (not ported) | Postiz uses httpOnly `auth` cookie set by backend middleware; NetAmplify's NestJS returns JWT in response body, so client sets a cookie here
apps/web/src/app/{page,login,signup,dashboard}/page.tsx | - | New files (not ported) | M1 gate placeholder — Postiz dashboard/calendar/composer ported in M3/M5
apps/web/tsconfig.json | - | Added baseUrl:'.' + paths @/* + @netamplify/web/* | Next.js convention; extends tsconfig.base.json
tsconfig.base.json | 31 | Added @netamplify/web/* path | New workspace package alias

apps/web/src/lib/platforms.ts | - | New file | THE 10 platform registry (user-fixed list); values copied from backend PLATFORM_CONFIG, no other platform may appear
apps/web/src/lib/theme.tsx | - | Ported from Postiz mode.component.tsx (cookie 'mode', body class swap) | react-use-cookie replaced with plain document.cookie — dependency not installed in apps/web
apps/web/src/components/layout/mode.component.tsx | - | SVGs + toggle ported verbatim from Postiz mode.component.tsx | cookie/emitter internals moved to ThemeProvider
apps/web/src/components/layout/menu-item.tsx | - | Ported verbatim from Postiz new-layout/menu-item.tsx | import paths only
apps/web/src/components/layout/top.menu.tsx | - | Ported structure from Postiz top.menu.tsx | items are NetAmplify routes; Calendar/Analytics/Settings icons copied verbatim, other icons matched in same 1.5-stroke style; postiz-only items (Agent/Automations/Media/Billing/Affiliate) not ported — NetAmplify has no such features
apps/web/src/components/layout/logo.tsx | - | Ported structure from Postiz new-layout/logo.tsx | text mark instead of postiz logo.svg — no NetAmplify brand asset exists
apps/web/src/components/layout/title.tsx | - | Ported pattern from Postiz layout/title.tsx | title map is NetAmplify routes, no i18n service
apps/web/src/components/layout/shell.tsx | - | Ported from Postiz new-layout/layout.component.tsx | removed CopilotKit/Mantine/billing/sentry/streak/notifications/language/chrome-extension/impersonate/org-selector/announcement/tooltips — NetAmplify has none of these; added logout button + user email
apps/web/src/app/(app)/layout.tsx | - | New route group guard (cookie check → /login) | App Router equivalent of Vite app's RequireAuth
apps/web/src/app/layout.tsx | 12-27 | Reads `mode` cookie server-side to set initial body class | prevents theme flash; Postiz default dark kept
apps/web/src/app/(app)/dashboard/page.tsx | - | Placeholder panel inside shell | M3 replaces with ported Postiz calendar dashboard
apps/web/src/lib/api.ts | - | Extended with connections/postcards/publish/platforms/media/tags endpoint types copied from apps/frontend/src/lib/api.ts | same API contract, typed (zod checks dropped — apps/web has zod but page code validates via TS types)

## M2 — Logos and Select
apps/web/public/icons/platforms/ | - | Copied 36 PNGs + 3 YouTube SVGs verbatim from Postiz public/icons/platforms/ | Logo assets for PlatformIcon component
apps/frontend/public/icons/platforms/ | - | Same 36 PNGs + 3 SVGs copied to Vite frontend | Connections page logos (Issue 3 fix)
apps/web/src/components/PlatformIcon.tsx | 1-147 | Copied verbatim from Postiz apps/frontend/src/components/ui/platform.icon.component.tsx | No adaptations needed — uses clsx + plain <img>, no Next.js/Mantine deps
apps/frontend/src/components/PlatformIcon.tsx | - | New file (adapted from Postiz PlatformIcon) | Maps NetAmplify enum values (DISCORD, TWITTER_COOKIE) to Postiz PNG filenames (discord.png, x.png) + colored-circle fallback for missing logos
apps/frontend/src/pages/ConnectChecklist.tsx | 10,380-384,538-550 | Added PlatformIcon import + logo before platform name + YOUTUBE/THREADS to platformName | Issue 3 fix: connections page now shows logos
apps/frontend/src/pages/History.tsx | 36-37,43-44 | Added bg-background border-input to native <select>s | Issue 2 fix: white-filled selects on dark theme
apps/frontend/src/components/LivePreviewGrid.tsx | 105 | bg-white ring-zinc-200 → bg-card ring-border | Issue 2 fix: theme-aware card background
apps/frontend/src/components/MediaLibrary.tsx | 52 | bg-white ring-zinc-200 → bg-card ring-border | Issue 2 fix: theme-aware card background
apps/frontend/src/pages/History.tsx | 66 | bg-zinc-50 → bg-card | Issue 2 fix: theme-aware status row

apps/web/src/components/ui/icons.tsx | - | Subset port of Postiz components/ui/icons/index.tsx (DropdownArrowIcon/PlusIcon + matched Check/Cross) | only needed icons; postiz per-icon modeEmitter light/dark fill wiring dropped — currentColor follows text color in both themes
apps/web/src/components/ui/input.tsx | - | New component styled in Postiz input language | replaces ad-hoc native inputs app-wide
apps/web/src/components/ui/select.tsx | - | Generic select on Postiz pattern (automation.select.component.tsx: trigger button + dropdown + click-outside) | @mantine/hooks useClickOutside replaced with a local listener — avoids installing Mantine for one hook
apps/web/src/components/views/connections.tsx | - | Behavior ported verbatim from Vite ConnectChecklist.tsx (fields/steps/docs/trust copy/OAuth redirect/X browser capture/Test Publish/Why-is-this-safe) into Postiz card styling | react-query → SWR (apps/web server-state lib); token from cookie instead of localStorage; only the 10 user-fixed platforms render from @/lib/platforms; X merged to one row (TWITTER_COOKIE preferred); YOUTUBE/THREADS trust copy written in same tone (missing in Vite app)
apps/web/src/lib/api.ts | - | + captureTwitter / testPublishTwitter endpoints | Vite app called these via raw fetch; typed here
apps/web/src/lib/auth.tsx | - | + getTokenCookie() export | OAuth redirect + raw fetches need the raw JWT

## M3 — Dashboard, PostRow, Calendar
(pending)

## M4 — History and PostDrawer
(pending)

## M5 — Composer and previews
(pending)

## M6 — Tags
(pending)

## M7 — Analytics
(pending)

## M8 — Admin panel
(pending)

## M9 — Cleanup
(pending)

## M3/M6/M8 backend (additive endpoints)

Backend-only milestone implementing the approved additive API contract (apps/web/CONVENTIONS.md "New additive endpoints"). No existing behavior modified; new models/columns are additive (Prisma client regenerates from this schema on next `pnpm run prisma-generate` — no migration was run in this sandbox, no Postgres available).

libraries/nestjs-libraries/src/database/prisma/schema.prisma | - | + enum Role {USER,ADMIN}; User.role @default(USER); Post.scheduledAt DateTime?; + Tag (name unique-per-user, hex color) + PostCardTag (composite PK postCardId+tagId, both sides cascade) | data model for role-gated admin panel, tags panel, calendar reschedule
libraries/nestjs-libraries/src/validation/schemas.ts | - | + TAG_NAME/TAG_COLOR/TAG_CREATE/TAG_UPDATE/POSTCARD_TAG_ATTACH/POST_RESCHEDULE schemas + type exports | server-side Zod for the new endpoints (repo single-source-of-truth convention)
libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts | - | + updateScheduledAt(userId,id,date) + deleteById(userId,id) | ownership-scoped repo methods backing PATCH/DELETE /api/posts/:id
libraries/nestjs-libraries/src/database/prisma/tags/tags.repository.ts | - | New TagRepository + PostCardTagRepository | userId-scoped tag CRUD + join-row ops (repository-in-library pattern, like posts)
libraries/nestjs-libraries/src/database/prisma/users/users.repository.ts + users.service.ts | - | + listAll() — select id,email,name,role,createdAt only | admin user table source; passwordHash never fetched
apps/backend/src/services/auth/auth.service.ts + strategies/jwt.strategy.ts + api/routes/auth.controller.ts | - | /api/auth/me + JwtStrategy now return `role` ('USER'|'ADMIN') | M8 admin gating needs role on the client and on req.user for AdminGuard
apps/backend/src/services/publish/publish.controller.ts + publish.service.ts | - | + PATCH /api/posts/:id {scheduledAt} — validates, updates Post.scheduledAt, re-delays every QUEUED BullMQ job, returns post view; + DELETE /api/posts/:id — deletes Post+PostTargets (cascade), BullMQ jobs left to no-op in the worker | M3 calendar drag-reschedule + cancel; Vite History.tsx had no cancel endpoint, this is new surface per the approved contract
apps/backend/src/services/tags/tags.controller.ts + tags.service.ts + tags.module.ts | - | New: GET/POST/PATCH/DELETE /api/tags + POST /api/postcards/:id/tags {tagId} + DELETE /api/postcards/:id/tags/:tagId | M6 tags panel CRUD; JwtAuthGuard + userId scoping + Zod validation, attach idempotent, 404 on non-owned card/tag
apps/backend/src/services/admin/admin.guard.ts + admin.service.ts + admin.controller.ts + admin.module.ts | - | New: GET /api/admin/users behind AdminGuard (extends JwtAuthGuard; role !== 'ADMIN' → 403 FORBIDDEN) | M8 admin panel user table
apps/backend/src/api/api.module.ts | - | + TagsModule + AdminModule in imports/exports | register the additive modules
