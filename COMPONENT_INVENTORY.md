# NetAmplify Phase 2 — Component Inventory

## Mirrored Postiz Structure (apps/web/src/gitroom/)

758 files copied from Postiz (commit 12e34e5) preserving the original folder structure + @gitroom/* import specifiers.

### apps/web/src/gitroom/frontend/ (from Postiz apps/frontend/src/)
- `app/` — Next.js App Router pages (layout, launches, integrations, settings, billing, analytics, media, etc.)
- `components/` — layout, new-layout, launches, new-launch, platform-analytics, media, billing, etc.
- `fonts/` — Plus Jakarta Sans font

### apps/web/src/gitroom/react/ (from Postiz libraries/react-shared-libraries/src/)
- `form/` — Input, Button, Select, Checkbox, MultiSelect, ColorPicker, etc.
- `helpers/` — Uppy upload, Mantine wrapper, PostHog, useTrack, SafeImage, etc.
- `toaster/` — Toast notifications
- `translation/` — i18next + 15 locale JSON files

### apps/web/src/gitroom/helpers/ (from Postiz libraries/helpers/src/)
- `utils/` — timer, fetch, strip links/html/markdown, count length, etc.
- `auth/` — JWT + bcrypt helpers
- `decorators/` — plug decorator
- `subdomain/` — subdomain management
- `configuration/` — configuration checker
- `swagger/` — Swagger loader

### apps/web/src/gitroom/nestjs-libraries/ (from Postiz libraries/nestjs-libraries/src/)
- `dtos/` — ~50 DTOs (auth, posts, integrations, billing, media, etc.)
- `integrations/` — social provider interface + integration manager
- `services/make.is.ts` — makeId helper
- (backend-only dirs excluded from compile: database, platforms, queue, upload, redis, etc.)

## Porting Status

| Component | Source file | Status | Notes |
|---|---|---|---|
| PlatformIcon | gitroom/frontend/components/ui/platform.icon.component.tsx | PORTED (to apps/web/src/components/) | Verbatim copy, compiles clean |
| Theme tokens (colors.scss) | gitroom/frontend/app/colors.scss | PORTED (to apps/web/src/app/globals.css) | Verbatim + Tailwind 4 @config header |
| Tailwind config | gitroom/frontend/tailwind.config.cjs | PORTED (to apps/web/tailwind.config.cjs) | Verbatim copy |
| Layout component | gitroom/frontend/components/new-layout/layout.component.tsx | NOT_PORTED | Needs: strip Sentry/CopilotKit/Stripe/i18n, adapt auth |
| TopMenu sidebar | gitroom/frontend/components/layout/top.menu.tsx | NOT_PORTED | Needs: adapt nav items to NetAmplify routes |
| Calendar | gitroom/frontend/components/launches/calendar.tsx | NOT_PORTED | 1684 lines, needs: adapt data layer to compat API |
| Composer (editor.tsx) | gitroom/frontend/components/new-launch/editor.tsx | NOT_PORTED | 1416 lines, needs: TipTap (already in deps) + adapt data layer |
| PostRow (Postflare) | postflare/src/components/posts/PostRow.tsx | NOT_PORTED | 30 lines, needs: adapt useApp/usePostDrawer contexts |
| PostDrawer (Postflare) | postflare/src/components/posts/PostDrawer.tsx | NOT_PORTED | 435 lines, needs: adapt to NetAmplify publish logs |
| Select/Input | gitroom/react/form/{input,button}.tsx | NOT_PORTED | Needs: react-hook-form (in root deps) |
| Analytics | gitroom/frontend/components/platform-analytics/ | NOT_PORTED | Needs: chart.js + adapt data layer |
| Tags | gitroom/frontend/components/launches/tags.component.tsx | NOT_PORTED | Needs: Tags model + API (M6) |

## Missing npm dependencies (for full Postiz compile)

132 typecheck errors from these missing packages:
- @copilotkit/react-core, @copilotkit/react-textarea, @copilotkit/react-ui, @copilotkit/runtime-client-gql
- @sentry/nextjs, @sentry/react
- @solana/wallet-adapter-base, @solana/wallet-adapter-react, @solana/web3.js
- @stripe/react-stripe-js, @stripe/stripe-js
- @dub/analytics/react
- react-i18next
- slate
- @postiz/wallets (custom package)
- zustand, swr, react-dnd, @uppy/react, @mantine/*, chart.js

Strategy: install per-milestone only the deps the ported components need. Don't install everything upfront.
