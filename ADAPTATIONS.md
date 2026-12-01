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

**Packages installed (apps/web, bun):** react-dnd@16.0.1 + react-dnd-html5-backend@16.0.1 (postiz calendar.tsx:37 uses react-dnd — NOT dnd-kit; ported faithfully), lodash@4.18.1 + @types/lodash (groupBy/sortBy from postiz calendar.tsx:45).

**Backend (additive serialization, follows the 951176b patterns):**
libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts | findById/listByUser | + `postCard: { select: { id, title, summary } }` include (new PostCardView type) | the web calendar binds PostCard titles to posts; the list/get views exposed no card linkage
apps/backend/src/services/publish/publish.service.ts | PublishResultView + toView | + postCardId, scheduledAt (ISO or null), postCard { id, title, summary } when loaded | additive fields the M3 calendar places posts by (no existing field touched)

apps/web/src/lib/api.ts | Post type, api.publish | + postCardId/scheduledAt/postCard on Post; + reschedule(token, id, ISO) → PATCH /api/posts/:id; + cancel(token, id) → DELETE /api/posts/:id | typed client for the additive endpoints (contract in CONVENTIONS.md)
apps/web/src/lib/posts.ts | - | New shared view-model layer: CalendarPost, postState (derived ERROR/PUBLISHED/QUEUED from target statuses), postDate (scheduledAt ?? createdAt), postTitle (postCard linkage), isUpcoming, loadAllPosts (loops pages — GET /api/posts has NO date-range params, so the calendar loads everything once and filters client-side; backend caps pageSize at 50) | postiz's /posts?display&startDate&endDate per-range fetch has no NetAmplify equivalent
apps/web/src/components/views/calendar.tsx | - | THE port: postiz launches/calendar.tsx (1683 lines) + calendar.context.tsx + filters.tsx (header) + launches.component.tsx (page column) merged into one view file (the milestone's file list names one). Views (month grid/week/day/list, now-lines, view switcher, prev/next/today, list pager + state chips, skeletons, drag-reschedule) are postiz's structure and classes. Adaptations: i18n (useT/i18next/locales) → English literals; post.state → derived from targets; post.integration (single channel/avatar) → post.targets platform icons; integrations ← api.connections.list filtered to the 10 platforms, one X row (TWITTER_COOKIE preferred), no posting times/avatars exist so time:[] and picture:''; per-range fetch → loadAllPosts + client-side filtering; drop/PUT /posts/:id/date → optimistic changeDate + api.publish.reschedule (PATCH) + refetch, rollback via refetch on error; "what do you want to do" republish modal dropped (backend rejects non-QUEUED with 409 — inline error instead); deleteDialog → window.confirm + api.publish.cancel; openPost /posts/:id/release-url → target.platformPostUrl; useToaster → context error slot rendered as inline banner (shell.tsx convention); react-use-cookie 'calendar-display' → local document.cookie hook (theme.tsx precedent); newDayjs/fromUtc (user-timezone) → plain dayjs (no timezone feature); URL search-param sync dropped; dropped postiz-only features with no NetAmplify surface yet: AddEditModal composer (M5), statistics/debug-export/duplicate/preview modals (M7), tags chips (M6), sets, recurring posts (intervalInDays), impersonation/creation-method badge, customer/org filters, SelectCustomer/SelectChannels/BottomSheet, channels sidebar (no posting times to manage), dnd-provider editor-path filtering (kept the window context guard); loading skeleton rows replace postiz's "Loading…" text (quality gate); honest empty-state hint above the grid; list-view rows render the PostRow port (milestone instruction) instead of postiz's CalendarItem
apps/web/src/components/posts/post-row.tsx | - | Ported from postflare src/components/posts/PostRow.tsx (30 lines): compact row — leading icons, excerpt, meta line, trailing slot. Adapted fields: AccountAvatar → the target platform icons (platformIcon()); content excerpt → postCard title ('(no title)' fallback); account name → target platform names; useApp/usePostDrawer → props only, click opens the first platformPostUrl; cn → clsx; zinc-* classes → Postiz tokens (CONVENTIONS.md #6)
apps/web/src/components/views/dashboard.tsx | - | New (replaces the M1 placeholder at (app)/dashboard/page.tsx): overview cards (upcoming posts count, published this week from target publishedAt, connected platforms N/10 with the M2 progress-bar pattern) + the next 5 upcoming posts as PostRows; skeletons while loading, honest empty states, real data only
apps/web/src/app/(app)/calendar/page.tsx + dashboard/page.tsx | - | Thin wrappers around the views (convention #8); routes verified in `next build`
apps/web/src/components/ui/icons.tsx | - | + ChevronUpIcon copied verbatim (postiz icons/index.tsx:123) for the month-view show-less on phones
apps/web/src/app/globals.css | - | + .repeated-strip/.col-calendar ported from postiz app/global.scss (past-cell stripes + "Date passed" hint); + @custom-variant mobile/tablet/iconBreak/maxMedia/minCustom/custom with the exact postiz screen values | Tailwind 4 cannot compile the v3 `raw` screens from the JS config (build-breaking, pre-existing) — darkMode precedent extended
apps/web/tailwind.config.cjs | screens block | Removed (values moved to globals.css @custom-variant; 'xs' unused) | same build blocker: TW4 derived invalid container media queries from raw screens
apps/web package.json | deps | tailwind-scrollbar ^3.1.0 → ^4.0.2, tailwindcss-rtl ^0.9.0 → ^1.0.0 | the v3 plugins require unexported TW3 internals (tailwindcss/lib/util/toColorValue, escapeClassName) — `next build` failed on the clean M1/M2 tree too (pre-existing); the v4 lines support Tailwind 4 and keep the same scrollbar/rtl utilities

**Quality gates:** `tsc --noEmit` passes; `next build` passes (routes /calendar + /dashboard); no native <select> (postiz chip switcher); every post row/item shows its targets' platform icons; skeletons + honest empty states on calendar and dashboard; mobile: breakpoints kept throughout.

## M4 — History and PostDrawer

**Packages installed:** none — postflare's lucide-react / react-router / useFetch / useConfirm / useToast stack was not ported (existing clsx/swr/dayjs + window.confirm cover it; per-file notes below).

**Backend (additive serialization, same 951176b pattern as M3):**
libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts | PostCardView + findById/listByUser postCard select | + description, techStack | M4 drawer post-details panel; the M3 id/title/summary shape is untouched, only fields added
apps/backend/src/services/publish/publish.service.ts | PublishResultView.post.postCard | Pick<id,title,summary> → PostCardView | widening of the same additive projection; toView spreads post.postCard unchanged

apps/web/src/lib/api.ts | PostCardRef | + description: string, techStack: string[] | mirrors the backend projection; api.publish already had list/get/reschedule/cancel/retry from M3 — no new method needed
apps/web/src/lib/posts.ts | - | + PostFilterState/postFilterState (postflare status chips mapped onto postState; CANCELLED = every target SKIPPED — NetAmplify cancel DELETEs the post, so all-SKIPPED is the only remaining cancelled shape) + loadAllPostsChecked (the M3 loadAllPosts loop, additionally reporting total and totalWithoutItems) | History chip counts need all posts client-side (GET /api/posts has no account/date params) and the task's guard for the Vite "total=29, items=[]" bug
apps/web/src/components/views/history.tsx | - | THE port: postflare src/pages/PostsPage.tsx (363 lines) — PageHeader, status chips with live counts, search box, filter select, PostRow list, 6-row skeleton, honest empty state with Clear filters, "Showing the latest 1000 posts." note. Adaptations: useSearchParams URL state → local useState (calendar precedent); FILTERS {All,Scheduled,Published,Failed,Cancelled} → postFilterState (drafts/needs_check have no NetAmplify state); playbook Select + AccountFilterSelect → ONE platform Select whose options come ONLY from PLATFORM_ROWS (10, X once; a post matches X via TWITTER or TWITTER_COOKIE targets); search hits the postCard title + platform names + target error text (Post has no content field); table + MobileRow → the M3 PostRow (already responsive) with the M4 onOpen drawer hook; RowActions (edit/retry/cancel/delete per row) dropped — every action lives in the drawer; NEW vs postflare: "Load more" (20 rows, resets on filter change) + the totalWithoutItems inline warning (role=alert) so the old bug can never look like "No posts yet"; "New post" button dropped (composer is M5); postflare zinc pill chips → postiz list-state segmented control (filters.tsx pattern); lucide Search → inline 1.5-stroke SVG (top.menu.tsx precedent)
apps/web/src/components/posts/post-drawer.tsx | - | THE port: postflare src/components/posts/PostDrawer.tsx (434 lines) — PostDrawerProvider + usePostDrawer + usePostActions + PostDrawer + PostBody + Actions structure kept whole. Drawer UI: postflare ui/Dialog.tsx Drawer → Postiz tokens, createPortal(document.body), backdrop click + Escape close (focus trap not required), body scroll lock (useOverlay pattern), w-full max-w-[576px] = full-width on mobile (postflare responsive classes kept), role=dialog + aria-label. Data: api.posts.get → api.publish.get via SWR; 4s poll while any target is PUBLISHING (postflare polled status==='publishing'); group tab strip kept for openPost(string[]) (NetAmplify rows open one post, our groups are the targets). Body: post details = postCard title/summary/description/techStack chips (backend projection extended above); whole-post failed/skipped summary blocks (postflare red/amber error blocks); per-platform target cards — platform icon, status chip, publishedAt, error when FAILED, platformPostUrl link, attempts count — each with the publish-log vertical timeline QUEUED → PUBLISHING → SUCCESS/FAILED built ONLY from available data (queuedAt = postDate, publishedAt, error; no timestamp invented). Actions: Retry per FAILED target (api.publish.retry, spinner + inline result + drawer refresh), Cancel when QUEUED and Delete — both api.publish.cancel (DELETE /api/posts/:id) behind window.confirm (postflare Confirm+Toast → calendar precedent, inline result text), Open link to the first platformPostUrl, Delete hidden while any target PUBLISHING (postflare rule); Edit/Duplicate (composer M5), needs_check mark-published dialog, PlaybookLine, PostPerformance (M7), PostCampaign, per-provider settings table, PlatformPreview (M5) dropped — no NetAmplify surface yet
apps/web/src/components/posts/post-row.tsx | - | + optional onOpen prop — a row with a drawer opens it instead of the first platformPostUrl; the M3 default (open the URL) is kept for the dashboard; + aria-label on the row button | History rows must open the PostDrawer (task requirement)
apps/web/src/components/ui/select.tsx | - | + optional aria-label prop forwarded to the trigger button | a11y requirement for the platform filter control
apps/web/src/app/(app)/history/page.tsx | - | Thin wrapper around HistoryView (convention #8); the /history route was already in top.menu/title | route compiled in `next build`

**Quality gates:** `tsc --noEmit` clean; `bun run build` passes with route /history (the tailwind "dangling combinator" custom-variant warnings are the pre-existing M3 noise, not new); no native `<select>`; skeletons + honest empty states everywhere; drawer is Escape/backdrop closable, mobile full-width.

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
