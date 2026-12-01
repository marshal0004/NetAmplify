# NetAmplify apps/web — porting conventions (M1+ established)

These conventions are FIXED. Every ported file must follow them.

## Source repos
- Postiz: /home/z/repos/postiz (AGPL-3.0 — log every copy in ADAPTATIONS.md)
- Postflare: /home/z/repos/postflare
- Target: /home/z/repos/NetAmplify/apps/web (Next.js 16 App Router, Tailwind v4 via
  @config tailwind.config.cjs which already contains ALL Postiz tokens/classes)

## Hard rules
1. PLATFORMS: ONLY the 10 in `src/lib/platforms.ts` (LinkedIn, Discord, Dev.to,
   Telegram, Bluesky, X (Twitter), Facebook, Instagram, YouTube, Threads).
   X = TWITTER or TWITTER_COOKIE; the UI shows ONE X row (TWITTER_COOKIE preferred).
   NO other platform identifier may appear anywhere.
2. Copy files >300 lines WHOLE first, then adapt. Never rewrite in your own style.
3. Log every adaptation in /home/z/repos/NetAmplify/ADAPTATIONS.md
   (format: `file | lines | what | why` under the milestone section).
4. Import map (postiz → netamplify):
   - `@gitroom/frontend/components/ui/icons` → `@/components/ui/icons`
   - `@/components/PlatformIcon` exists verbatim (no changes)
   - `clsx`, `dayjs`, `swr`, `react-hook-form`, `zod` are installed
   - anything else must be installed into apps/web via `bun install <pkg>`
     (run inside /home/z/repos/NetAmplify/apps/web) AND logged
5. Data layer: `@/lib/api.ts` `api.*` client (typed, Bearer-token param) —
   NEVER raw fetch in views. Auth token via `getTokenCookie()` from `@/lib/auth`.
6. Styling: Postiz tokens only (bg-newBgColorInner, border-newTableBorder,
   text-newTextColor, text-textItemBlur, bg-boxHover, bg-btnPrimary, rounded-[12px],
   etc). All of Postiz's tailwind.config.cjs is loaded — classes resolve.
   Screens: `mobile:` (max-width:1025px), `custom:` (max-height:800px),
   `minCustom:` (min-height:800px).
7. NO native `<select>` — use `@/components/ui/select.tsx` (Select component)
   or `@/components/ui/input.tsx` (Input).
8. Pages go under `src/app/(app)/<route>/page.tsx` as thin wrappers around
   view components in `src/components/views/<name>.tsx` (named exports) so the
   sandbox preview can reuse the same views.
9. Icons: `@/components/ui/icons` (DropdownArrowIcon, PlusIcon, CheckIcon,
   CrossIcon). Add more by copying verbatim from postiz icons/index.tsx.
10. Dark mode: `.dark`/`.light` on body via `@/lib/theme` (ThemeProvider).
    Never use `dark:` Tailwind variant with media queries.
11. TypeScript strict. Typecheck with:
    `cd /home/z/repos/NetAmplify/apps/web && ./node_modules/.bin/tsc --noEmit`
    (node_modules installed; bun install if a new dep was added first)
12. Commit after each milestone with `git -c user.email=z@z.ai -c user.name=z commit`.

## API contract (NestJS backend, base URL via NEXT_PUBLIC_BACKEND_URL)
- api.auth.login/signup/me(token)
- api.connections.list/connect/disconnect/oauthStart/captureTwitter
- api.postcards.list/get/create/update/remove/preview
- api.publish.list/get/publish/retry/testPublishTwitter
- api.platforms.list / api.media.list/remove / api.tags.*
- New additive endpoints (backend task implements them):
  - PATCH  /api/posts/:id        { scheduledAt }  → 200 { post }   (reschedule)
  - DELETE /api/posts/:id                        → 204            (cancel+delete)
  - GET/POST/PATCH/DELETE /api/tags                              (tag CRUD)
  - POST   /api/postcards/:id/tags  { tagId } / DELETE …/tags/:tagId
  - GET    /api/admin/users (ADMIN only, 403 for others)
  - User.role ('USER' | 'ADMIN') returned by /api/auth/me

## Post schema note
Post = { post: { id, createdAt, targets: PostTarget[] } }; PostTarget = {
id, platform, status QUEUED|PUBLISHING|SUCCESS|FAILED|SKIPPED, error,
platformPostUrl, attempts, publishedAt }. There is no title in the Post
model — the calendar binds PostCard titles via the cardId field on Post
(backend: Post.postCardId) when available; the publish list returns posts
with postCard relation where the backend includes it (check the
publish.controller GET /api/posts query shape before coding).
