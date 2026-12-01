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
