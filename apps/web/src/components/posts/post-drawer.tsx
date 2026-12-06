'use client';

// NetAmplify Web — PostDrawer (M4).
//
// Ported from postflare src/components/posts/PostDrawer.tsx (434 lines) —
// the side drawer that opens when a History row is clicked, with the post
// details, the per-platform target list and the publish-log timeline, plus
// the shared actions (retry/cancel/remove with confirmation). The port keeps
// postflare's structure (provider + usePostDrawer + usePostActions +
// PostDrawer + PostBody + Actions); adapted to NetAmplify's real surfaces:
//   - data: postflare PostDTO (account + content + logs[]) → NetAmplify
//     CalendarPost (targets[] + postCard linkage, no log table); the drawer
//     fetches GET /api/posts/:id via api.publish.get and derives the log
//     timeline from the data we have (queuedAt = scheduledAt ?? createdAt,
//     publishedAt, attempts).
//   - the drawer UI itself: postflare ui/Dialog.tsx Drawer → local Drawer
//     with Postiz tokens (bg-newBgColorInner / border-newTableBorder),
//     portal to document.body, backdrop click + Escape close (focus trap
//     not required), scroll lock like postflare's useOverlay.
//   - per-platform: postflare groups (one content → N accounts, tab strip)
//     → NetAmplify targets (one PostCard → N platforms); the tab strip is
//     kept for openPost(string[]) callers, the body renders one card per
//     PostTarget with its own QUEUED → PUBLISHING → SUCCESS/FAILED timeline.
//   - actions: retry is per FAILED target (POST /api/posts/:id/targets/
//     :targetId/retry — postflare retried the whole post); cancel + delete
//     both call DELETE /api/posts/:id (api.publish.cancel) after
//     window.confirm (postflare used its Confirm/Toast dialogs; the M3
//     calendar set the window.confirm + inline-error precedent).
//   - dropped (no NetAmplify surface yet): Edit/Duplicate (composer is M5),
//     needs_check mark-published dialog (no such state), PlaybookLine,
//     PostPerformance (M7), PostCampaign, per-provider settings table,
//     PlatformPreview (M5 previews), toasts (inline result text instead).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import useSWR, { mutate as globalMutate } from 'swr';
import dayjs from 'dayjs';
import { api, type PostTarget } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import { PlatformIcon } from '@/components/PlatformIcon';
import { platformIcon, platformName } from '@/lib/platforms';
import { CrossIcon } from '@/components/ui/icons';
import { ComposerModal } from '@/components/composer/composer-modal';
import {
  postDate,
  postState,
  postTitle,
  type CalendarPost,
  type PostViewState,
} from '@/lib/posts';

// ---------------------------------------------------------------------------
// Context (postflare PostDrawerProvider / usePostDrawer)

interface DrawerApi {
  openPost: (ids: string | string[]) => void;
}
const Ctx = createContext<DrawerApi | null>(null);

/**
 * Mounts the drawer for the app subtree. `onChanged` is the caller's
 * list-refresh (History mutates) — postflare invalidated its global useFetch
 * cache, NetAmplify's SWR lives in the History view.
 */
export function PostDrawerProvider({
  children,
  onChanged,
}: {
  children: ReactNode;
  onChanged?: () => void;
}) {
  const [ids, setIds] = useState<string[] | null>(null);
  const openPost = useCallback(
    (v: string | string[]) => setIds(Array.isArray(v) ? v : [v]),
    [],
  );
  // After a retry/cancel/delete inside the drawer, revalidate every SWR cache
  // keyed to posts/publish — that refreshes the History list, the Calendar
  // list and this drawer's own post, without each view wiring its own hook.
  const handleChange = useCallback(() => {
    onChanged?.();
    void globalMutate(
      (key) =>
        Array.isArray(key) &&
        typeof key[0] === 'string' &&
        /posts|publish/.test(key[0]),
    );
  }, [onChanged]);
  const drawerApi = useMemo(() => ({ openPost }), [openPost]);
  return (
    <Ctx.Provider value={drawerApi}>
      {children}
      {ids && (
        <PostDrawer ids={ids} onClose={() => setIds(null)} onChanged={handleChange} />
      )}
    </Ctx.Provider>
  );
}

export function usePostDrawer(): DrawerApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePostDrawer outside provider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Shared actions (postflare usePostActions)

export interface ActionResult {
  ok: boolean;
  /** success copy or the error text — rendered inline (postflare toasted). */
  message: string;
}

/** Shared post actions with window.confirm + inline results. */
export function usePostActions(onChanged?: () => void) {
  const token = getTokenCookie();
  const run = async (
    fn: () => Promise<unknown>,
    success: string,
  ): Promise<ActionResult> => {
    try {
      await fn();
      onChanged?.();
      return { ok: true, message: success };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  };
  return {
    /** Retry one FAILED target (NetAmplify retries targets, not posts). */
    retry: (postId: string, targetId: string) =>
      run(
        () => api.publish.retry(token!, postId, targetId),
        'Retry queued — the target is back in the publish queue.',
      ),
    /** Cancel a scheduled post (DELETE /api/posts/:id). */
    cancel: (post: CalendarPost) =>
      window.confirm(
        'Cancel this post? It will not be published and is removed from your history. This cannot be undone.',
      )
        ? run(
            () => api.publish.cancel(token!, post.id),
            'Post cancelled and removed.',
          )
        : Promise.resolve({ ok: false, message: '' }),
    /** Delete the post (same endpoint — postflare remove/cancel split). */
    remove: (post: CalendarPost) =>
      window.confirm(
        'Delete this post? It is removed from NetAmplify only; posts already live on the platforms stay live.',
      )
        ? run(
            () => api.publish.cancel(token!, post.id),
            'Post deleted.',
          )
        : Promise.resolve({ ok: false, message: '' }),
  };
}

// ---------------------------------------------------------------------------
// Drawer shell (postflare ui/Dialog.tsx Drawer → Postiz tokens)

function Drawer({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  // Escape closes (postflare useOverlay; focus trap not required here).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // scroll lock while open (postflare useOverlay)
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[200] flex justify-end">
      {/* backdrop click closes (postflare Drawer) */}
      <div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Post details drawer"
        tabIndex={-1}
        className={clsx(
          'relative flex h-full w-full max-w-[576px] flex-col border-l border-newTableBorder bg-newBgColorInner shadow-2xl focus:outline-none',
          // mobile: full width (w-full already covers it — postflare pattern)
        )}
      >
        <div className="flex items-center justify-between gap-[16px] border-b border-newTableBorder px-[20px] py-[14px]">
          <div className="min-w-0 flex-1 text-[16px] font-[600] text-newTextColor">
            {title}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close post drawer"
            title="Close"
            className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[8px] text-textItemBlur transition hover:bg-boxHover hover:text-newTextColor"
          >
            <CrossIcon size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center gap-[8px] border-t border-newTableBorder px-[20px] py-[12px]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Status chips

const POST_STATE_LABEL: Record<PostViewState, string> = {
  QUEUED: 'Scheduled',
  PUBLISHED: 'Published',
  ERROR: 'Failed',
};

const POST_STATE_CLASS: Record<PostViewState, string> = {
  QUEUED: 'bg-newColColor text-newTableTextFocused',
  PUBLISHED: 'bg-green-400/10 text-green-400',
  ERROR: 'bg-red-400/10 text-red-400',
};

function StatusChip({ post }: { post: CalendarPost }) {
  const state = postState(post);
  return (
    <span
      className={clsx(
        'rounded-[6px] px-[8px] py-[3px] text-[11px] font-[600] uppercase tracking-[0.4px]',
        POST_STATE_CLASS[state],
      )}
    >
      {POST_STATE_LABEL[state]}
    </span>
  );
}

const TARGET_STATUS_CLASS: Record<PostTarget['status'], string> = {
  QUEUED: 'bg-newColColor text-newTableTextFocused',
  PUBLISHING: 'bg-btnPrimary/10 text-btnPrimary',
  SUCCESS: 'bg-green-400/10 text-green-400',
  FAILED: 'bg-red-400/10 text-red-400',
  SKIPPED: 'bg-newColColor text-textItemBlur',
};

function TargetStatusChip({ status }: { status: PostTarget['status'] }) {
  return (
    <span
      className={clsx(
        'rounded-[6px] px-[8px] py-[3px] text-[11px] font-[600] uppercase tracking-[0.4px]',
        TARGET_STATUS_CLASS[status],
      )}
    >
      {status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// PostDrawer

function PostDrawer({
  ids,
  onClose,
  onChanged,
}: {
  ids: string[];
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [active, setActive] = useState(ids[0]);
  const token = getTokenCookie();
  // M5: the composer editing this post's PostCard (a queued post keeps its
  // card — the composer reuses it instead of recreating one)
  const [editing, setEditing] = useState(false);
  const {
    data: post,
    isLoading,
    mutate,
  } = useSWR(
    token && active ? ['publish-post', token, active] : null,
    () => api.publish.get(token!, active),
    { revalidateOnFocus: false },
  );
  // the full PostCard of the post being edited (postCardRef is only a
  // projection — the composer needs repo/live/cover URLs too)
  const { data: editCard } = useSWR(
    editing && token && post?.post.postCardId
      ? ['drawer-postcard', token, post.post.postCardId]
      : null,
    () => api.postcards.get(token!, post!.post.postCardId!),
    { revalidateOnFocus: false },
  );
  // Group fetch (postflare: one content across N accounts → tab strip).
  const group = useSWR(
    token && ids.length > 1
      ? ['publish-group', token, ids.join(',')]
      : null,
    () => Promise.all(ids.map((id) => api.publish.get(token!, id))),
    { revalidateOnFocus: false },
  );
  const p = post?.post;

  // Poll while a target is in flight (postflare polls while status
  // === 'publishing'; NetAmplify has per-target PUBLISHING). Include QUEUED so
  // the user sees the QUEUED → PUBLISHING → SUCCESS/FAILED transition live
  // right after publishing from the composer.
  const inFlight = p?.targets.some(
    (t) => t.status === 'PUBLISHING' || t.status === 'QUEUED',
  );
  useEffect(() => {
    if (!inFlight) return;
    const t = setInterval(() => void mutate(), 4000);
    return () => clearInterval(t);
  }, [inFlight, mutate]);

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        p ? (
          <div className="flex min-w-0 items-center gap-[10px]">
            <div className="flex shrink-0 items-center gap-[4px]">
              {p.targets.slice(0, 3).map((t) => (
                <PlatformIcon
                  key={t.id}
                  identifier={platformIcon(t.platform)}
                  size={18}
                  className="h-[18px] w-[18px] rounded-[4px]"
                  iconClassName="rounded-[4px]"
                />
              ))}
              {p.targets.length > 3 && (
                <span className="text-[11px] text-textItemBlur">
                  +{p.targets.length - 3}
                </span>
              )}
            </div>
            <span className="truncate">
              {postTitle(p) || <span className="italic text-textItemBlur">(no title)</span>}
            </span>
          </div>
        ) : (
          'Post'
        )
      }
      footer={
        p && (
          <Actions
            post={p}
            onClose={onClose}
            onChanged={onChanged}
            onEdit={
              postState(p) === 'QUEUED' && p.postCardId
                ? () => setEditing(true)
                : undefined
            }
          />
        )
      }
    >
      {ids.length > 1 && (
        <div className="flex gap-[6px] overflow-x-auto border-b border-newTableBorder px-[20px] py-[10px]">
          {ids.map((id) => {
            const gp = group.data?.find((x) => x.post.id === id)?.post;
            const selected = id === active;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActive(id)}
                aria-pressed={selected}
                className={clsx(
                  'flex shrink-0 items-center gap-[6px] rounded-full py-[4px] pl-[8px] pr-[12px] text-[12px] font-[500] border transition',
                  selected
                    ? 'border-btnPrimary bg-btnPrimary/10 text-btnPrimary'
                    : 'border-newTableBorder text-textItemBlur hover:bg-boxHover',
                )}
              >
                {gp ? (
                  <span className="truncate max-w-[140px]">
                    {postTitle(gp) || '(no title)'}
                  </span>
                ) : (
                  <span>…</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {!p ? (
        // skeleton (postflare drawer loading skeleton)
        <div className="flex flex-col gap-[16px] p-[20px]">
          <div className="h-[24px] w-[130px] rounded-[6px] bg-newSettings animate-pulse" />
          <div className="h-[96px] w-full rounded-[8px] bg-newSettings animate-pulse" />
          <div className="h-[160px] w-full rounded-[8px] bg-newSettings animate-pulse" />
          {isLoading && (
            <p className="text-[12px] text-textItemBlur">Loading post…</p>
          )}
        </div>
      ) : (
        <PostBody post={p} onChanged={onChanged} refresh={() => void mutate()} />
      )}
      {/* M5: the composer editing this post — the card is reused, the
          publish re-issues the post; the composer portal (z-[300]) sits
          above the drawer (z-[200]) */}
      {editing && editCard && p && (
        <ComposerModal
          open
          embeddedInDrawer
          postCard={editCard}
          initialPlatforms={p.targets.map((t) => t.platform)}
          scheduledAt={p.scheduledAt}
          onClose={() => setEditing(false)}
          onPublished={() => {
            setEditing(false);
            void mutate();
            onChanged?.();
          }}
        />
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Body (postflare PostBody)

function PostBody({
  post,
  onChanged,
  refresh,
}: {
  post: CalendarPost;
  onChanged?: () => void;
  /** re-fetch the drawer's own post (after a target retry). */
  refresh?: () => void;
}) {
  const state = postState(post);
  const card = post.postCard;
  const when = post.scheduledAt ?? post.createdAt;
  const totalAttempts = post.targets.reduce(
    (n, t) => n + (t.attempts ?? 0),
    0,
  );
  const failed = post.targets.filter((t) => t.status === 'FAILED');
  const skipped = post.targets.filter((t) => t.status === 'SKIPPED');
  const liveUrl = post.targets.find((t) => t.platformPostUrl)?.platformPostUrl;

  return (
    <div className="flex flex-col gap-[24px] p-[20px]">
      {/* status line (postflare: StatusBadge + when + attempts) */}
      <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
        <StatusChip post={post} />
        <span className="text-[14px] text-textItemBlur">
          {state === 'PUBLISHED'
            ? `Published ${dayjs(
                post.targets.find((t) => t.publishedAt)?.publishedAt ?? when,
              ).format('ddd MMM D, YYYY, HH:mm')}`
            : `${state === 'QUEUED' ? 'Scheduled for ' : ''}${dayjs(when).format('ddd MMM D, YYYY, HH:mm')}`}
        </span>
        {totalAttempts > post.targets.length && (
          <span className="text-[12px] text-textItemBlur">
            {totalAttempts} attempts across {post.targets.length} platforms
          </span>
        )}
        {liveUrl && (
          <a
            href={liveUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[12px] text-btnPrimary hover:underline"
          >
            Open on platform ↗
          </a>
        )}
      </div>

      {/* whole-post error summaries (postflare red/amber blocks, ours per target) */}
      {failed.length > 0 && (
        <div className="flex gap-[10px] rounded-[8px] bg-red-400/10 p-[14px] text-[13px] text-red-400">
          <span aria-hidden>⚠</span>
          <p className="min-w-0 break-words">
            Failed on {failed.map((t) => platformName(t.platform)).join(', ')} —
            see the publish log below each platform.
          </p>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="flex gap-[10px] rounded-[8px] bg-newColColor p-[14px] text-[13px] text-textItemBlur">
          <span aria-hidden>ℹ</span>
          <p className="min-w-0 break-words">
            {skipped.length === post.targets.length
              ? 'Every platform was skipped for this post (X monthly quota used) — nothing was published.'
              : `${skipped.map((t) => platformName(t.platform)).join(', ')} ${skipped.length === 1 ? 'was' : 'were'} skipped (quota).`}
          </p>
        </div>
      )}

      {/* post details (postflare Preview section; ours: the PostCard) */}
      <section>
        <h3 className="mb-[8px] text-[12px] font-[600] uppercase tracking-[0.4px] text-textItemBlur">
          Post card
        </h3>
        {card ? (
          <div className="flex flex-col gap-[10px] rounded-[8px] border border-newTableBorder p-[14px]">
            <p className="text-[14px] font-[600] text-newTextColor">
              {card.title}
            </p>
            {card.summary && (
              <p className="text-[13px] text-textItemBlur">{card.summary}</p>
            )}
            {card.description && (
              <div
                className="break-words text-[13px] leading-[1.5] text-newTextColor [&_p]:my-[6px] [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
                // card.description is the user's own TipTap HTML (stored on
                // the PostCard) — render it as rich text instead of leaking a
                // raw literal <p></p> into the preview.
                dangerouslySetInnerHTML={{ __html: card.description }}
              />
            )}
            {card.techStack.length > 0 && (
              <div className="flex flex-wrap gap-[6px]">
                {card.techStack.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-[6px] bg-newColColor px-[8px] py-[2px] text-[11px] font-[500] text-newTableTextFocused"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[13px] italic text-textItemBlur">
            No PostCard details for this post.
          </p>
        )}
      </section>

      {/* per-platform targets + publish-log timeline */}
      <section>
        <h3 className="mb-[8px] text-[12px] font-[600] uppercase tracking-[0.4px] text-textItemBlur">
          Platforms ({post.targets.length})
        </h3>
        <div className="flex flex-col gap-[12px]">
          {post.targets.map((t) => (
            <TargetCard
              key={t.id}
              post={post}
              target={t}
              onChanged={onChanged}
              refresh={refresh}
            />
          ))}
        </div>
      </section>

      <p className="font-mono text-[11px] text-textItemBlur">{post.id}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-platform target card with the publish-log timeline

/** One timeline step of the publish log (postflare log entry visual). */
function TimelineStep({
  state,
  label,
  ts,
  children,
}: {
  state: 'done' | 'current' | 'pending' | 'success' | 'failed';
  label: string;
  ts?: string | null;
  children?: ReactNode;
}) {
  return (
    <li className="relative">
      <span
        aria-hidden
        className={clsx(
          'absolute -left-[25px] top-[6px] size-[8px] rounded-full ring-[4px] ring-newBgColorInner',
          state === 'success' && 'bg-green-400',
          state === 'failed' && 'bg-red-400',
          state === 'current' && 'bg-btnPrimary animate-pulse',
          state === 'done' && 'bg-textItemBlur',
          state === 'pending' && 'bg-newTableBorder',
        )}
      />
      <p
        className={clsx(
          'text-[13px]',
          state === 'pending' ? 'text-textItemBlur' : 'text-newTextColor',
          state === 'failed' && 'text-red-400',
          state === 'success' && 'text-green-400',
        )}
      >
        {label}
      </p>
      {ts && <time className="text-[11px] text-textItemBlur">{ts}</time>}
      {children}
    </li>
  );
}

/** Decode literal `\uXXXX` escapes that platforms embed inside their JSON
 *  error blobs (Instagram/Facebook return localized messages as escaped
 *  sequences, which otherwise render as a wall of "\u0915\u093e…"). */
function decodeUnicode(s: string): string {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCodePoint(parseInt(hex, 16)),
  );
}

/** A platform error rendered as a friendly summary + a collapsible monospace
 *  log, so a 14-line IG JSON rejection stops blowing out the drawer height. */
function ErrorLog({ error }: { error: string }) {
  const [expanded, setExpanded] = useState(false);
  const decoded = useMemo(() => decodeUnicode(error), [error]);
  const summary = useMemo(() => {
    const m = decoded.match(/\{[\s\S]*?"message"[\s\S]*?\}/);
    if (!m) return null;
    try {
      const obj = JSON.parse(m[0]);
      const e = obj.error ?? obj;
      return [
        e.message,
        e.code != null ? `code ${e.code}` : null,
        e.error_subcode != null ? `sub ${e.error_subcode}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    } catch {
      return null;
    }
  }, [decoded]);
  return (
    <div className="mt-[4px] flex flex-col gap-[4px]">
      {summary && (
        <p className="break-words text-[12px] font-[600] text-red-400">
          {summary}
        </p>
      )}
      <div
        className={clsx(
          'overflow-auto rounded-[6px] bg-black/30 p-[8px] font-mono text-[11px] leading-[1.4] text-red-300',
          expanded ? 'max-h-[280px]' : 'max-h-[76px]',
        )}
      >
        <pre className="whitespace-pre-wrap break-words">{decoded}</pre>
      </div>
      {decoded.length > 160 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="self-start text-[11px] text-btnPrimary hover:underline"
        >
          {expanded ? 'Show less' : 'Show full log'}
        </button>
      )}
    </div>
  );
}

function TargetCard({
  post,
  target,
  onChanged,
  refresh,
}: {
  post: CalendarPost;
  target: PostTarget;
  onChanged?: () => void;
  refresh?: () => void;
}) {
  const actions = usePostActions(onChanged);
  const [retrying, setRetrying] = useState(false);
  const [retryResult, setRetryResult] = useState<ActionResult | null>(null);
  const queuedAt = postDate(post);
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);
  const [metricsAt, setMetricsAt] = useState<string | null>(null);
  const [metricsBusy, setMetricsBusy] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const retry = async () => {
    setRetrying(true);
    setRetryResult(null);
    const res = await actions.retry(post.id, target.id);
    setRetrying(false);
    setRetryResult(res);
    // show the requeued target (QUEUED) in the drawer; the 4s poll takes
    // over once it turns PUBLISHING.
    if (res.ok) refresh?.();
  };

  /**
   * Load this target's stored engagement metrics (GET /api/posts/:id/metrics)
   * — or fetch fresh ones when `force` (POST /api/analytics/refresh, 60s
   * cooldown). Skips (not_supported / cooldown) surface as plain text, never
   * fake numbers.
   */
  const loadMetrics = async (force: boolean) => {
    setMetricsBusy(true);
    setMetricsError(null);
    try {
      const token = getTokenCookie();
      if (force) {
        const res = await api.analytics.refresh(token!, post.id);
        const own = res.refreshed.find((r) => r.targetId === target.id);
        const skip = res.skipped.find((s) => s.targetId === target.id);
        if (own) {
          setMetrics(own.metrics);
          setMetricsAt(new Date().toISOString());
        } else {
          setMetricsError(skip?.reason ?? 'No metrics fetched');
        }
      } else {
        const res = await api.analytics.postMetrics(token!, post.id);
        const own = res.targets.find((t) => t.targetId === target.id);
        if (own) {
          setMetrics(own.metrics);
          setMetricsAt(own.metricsAt);
        }
      }
    } catch (err) {
      setMetricsError(
        err instanceof Error ? err.message : 'Could not load metrics',
      );
    } finally {
      setMetricsBusy(false);
    }
  };

  // The publish-log timeline built from the data we have: when the job was
  // queued (post scheduledAt ?? createdAt), the publishing step, and the
  // final state with its timestamp (publishedAt) or error text.
  const finalStep = () => {
    if (target.status === 'SUCCESS') {
      return (
        <TimelineStep
          state="success"
          label="Published"
          ts={
            target.publishedAt
              ? dayjs(target.publishedAt).format('MMM D, YYYY, HH:mm:ss')
              : null
          }
        >
          {target.platformPostUrl && (
            <a
              href={target.platformPostUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] text-btnPrimary hover:underline"
            >
              Open post ↗
            </a>
          )}
        </TimelineStep>
      );
    }
    if (target.status === 'FAILED') {
      return (
        <TimelineStep state="failed" label="Failed">
          {target.error && <ErrorLog error={target.error} />}
          {target.attempts != null && target.attempts >= 3 && (
            <p className="text-[12px] text-textItemBlur">
              Max attempts (3) reached — reconnect the platform to retry.
            </p>
          )}
        </TimelineStep>
      );
    }
    if (target.status === 'SKIPPED') {
      return (
        <TimelineStep state="done" label="Skipped">
          {target.error && (
            <p className="whitespace-pre-wrap break-words text-[12px] text-textItemBlur">
              {target.error}
            </p>
          )}
        </TimelineStep>
      );
    }
    return (
      <TimelineStep state="pending" label="Result" ts={null}>
        <p className="text-[12px] text-textItemBlur">
          {target.status === 'QUEUED'
            ? `waiting for ${queuedAt.format('ddd MMM D, HH:mm')}`
            : 'publishing in progress…'}
        </p>
      </TimelineStep>
    );
  };

  return (
    <div className="flex flex-col gap-[10px] rounded-[8px] border border-newTableBorder p-[14px]">
      {/* header: platform icon, name, status chip, attempts, retry */}
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
        <PlatformIcon
          identifier={platformIcon(target.platform)}
          size={20}
          className="h-[20px] w-[20px] rounded-[4px]"
          iconClassName="rounded-[4px]"
        />
        <span className="text-[14px] font-[500] text-newTextColor">
          {platformName(target.platform)}
        </span>
        <TargetStatusChip status={target.status} />
        {target.publishedAt && (
          <span className="text-[12px] text-textItemBlur">
            {dayjs(target.publishedAt).format('MMM D, HH:mm')}
          </span>
        )}
        {target.attempts != null && target.attempts > 0 && (
          <span className="text-[12px] text-textItemBlur">
            {target.attempts} attempt{target.attempts === 1 ? '' : 's'}
          </span>
        )}
        {target.platformPostUrl && (
          <a
            href={target.platformPostUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[12px] text-btnPrimary hover:underline"
          >
            View ↗
          </a>
        )}
        <span className="flex-1" />
        {target.status === 'FAILED' && (
          <button
            type="button"
            onClick={retry}
            disabled={retrying}
            aria-label={`Retry failed ${platformName(target.platform)} target`}
            className="flex h-[30px] items-center gap-[6px] rounded-[8px] border border-newTableBorder px-[10px] text-[12px] font-[500] text-newTextColor transition hover:bg-boxHover disabled:opacity-50"
          >
            {retrying ? (
              <span className="size-[12px] animate-pulse rounded-full border-[2px] border-newTableBorder border-t-btnPrimary" />
            ) : (
              '↻'
            )}
            {retrying ? 'Retrying…' : 'Retry'}
          </button>
        )}
      </div>
      {retryResult && (
        <p
          className={clsx(
            'text-[12px]',
            retryResult.ok ? 'text-green-400' : 'text-red-400',
          )}
        >
          {retryResult.message}
        </p>
      )}

      {/* engagement metrics (M9): stored values + on-demand refresh for the
          platforms whose APIs NetAmplify can query (Dev.to, Bluesky) */}
      {target.status === 'SUCCESS' && (
        <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px]">
          {metrics && Object.keys(metrics).length > 0 ? (
            Object.entries(metrics).map(([key, value]) => (
              <span
                key={key}
                className="rounded-full bg-newColColor px-[8px] py-[2px] text-[12px] text-newTextColor"
                title={metricsAt ? `Fetched ${dayjs(metricsAt).format('MMM D, HH:mm')}` : undefined}
              >
                {key}: <span className="font-[700]">{value}</span>
              </span>
            ))
          ) : (
            <span className="text-[12px] text-textItemBlur">
              {metricsError ?? 'No engagement metrics loaded'}
            </span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => void loadMetrics(metrics === null ? false : true)}
            disabled={metricsBusy}
            className="flex h-[26px] items-center gap-[6px] rounded-[6px] border border-newTableBorder px-[8px] text-[11px] font-[500] text-newTextColor transition hover:bg-boxHover disabled:opacity-50"
            title="Fetch fresh engagement metrics from the platform"
          >
            {metricsBusy ? '…' : '↻'} {metrics ? 'Refresh' : 'Load'}
          </button>
        </div>
      )}

      {/* publish-log timeline: QUEUED → PUBLISHING → SUCCESS/FAILED */}
      <ol className="relative flex flex-col gap-[12px] border-l border-newTableBorder pl-[20px]">
        <TimelineStep
          state="done"
          label="Queued"
          ts={queuedAt.format('MMM D, YYYY, HH:mm')}
        />
        <TimelineStep
          state={
            target.status === 'PUBLISHING'
              ? 'current'
              : target.status === 'QUEUED'
                ? 'pending'
                : 'done'
          }
          label="Publishing"
        >
          {target.status === 'PUBLISHING' && (
            <p className="text-[12px] text-textItemBlur">
              the platform is receiving the post…
            </p>
          )}
        </TimelineStep>
        {finalStep()}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Footer actions (postflare Actions)

function Actions({
  post,
  onClose,
  onChanged,
  onEdit,
}: {
  post: CalendarPost;
  onClose: () => void;
  onChanged?: () => void;
  /** M5: open the composer on this post's PostCard (queued posts only). */
  onEdit?: () => void;
}) {
  const actions = usePostActions(onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const state = postState(post);
  const liveUrl = post.targets.find((t) => t.platformPostUrl)?.platformPostUrl;

  const wrap = (key: string, fn: () => Promise<ActionResult>) => async () => {
    setBusy(key);
    setResult(null);
    const res = await fn();
    setBusy(null);
    if (res.message) setResult(res);
    if (res.ok) onClose();
  };

  return (
    <>
      {/* Edit: the M5 composer on this post's PostCard (postiz opens the
          add/edit modal on queued posts) */}
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="flex h-[36px] items-center gap-[8px] rounded-[8px] border border-newTableBorder px-[14px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
        >
          Edit post
        </button>
      )}
      {/* Cancel a scheduled post (postflare: scheduled → Cancel) */}
      {state === 'QUEUED' && (
        <button
          type="button"
          onClick={wrap('cancel', () => actions.cancel(post))}
          disabled={busy === 'cancel'}
          className="flex h-[36px] items-center gap-[8px] rounded-[8px] border border-newTableBorder px-[14px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover disabled:opacity-50"
        >
          {busy === 'cancel' && (
            <span className="size-[12px] animate-pulse rounded-full border-[2px] border-newTableBorder border-t-btnPrimary" />
          )}
          {busy === 'cancel' ? 'Cancelling…' : 'Cancel post'}
        </button>
      )}
      {liveUrl && (
        <a
          href={liveUrl}
          target="_blank"
          rel="noreferrer"
          className="flex h-[36px] items-center gap-[8px] rounded-[8px] border border-newTableBorder px-[14px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
        >
          Open ↗
        </a>
      )}
      <span className="flex-1" />
      {result && (
        <span
          className={clsx(
            'max-w-[280px] truncate text-[12px]',
            result.ok ? 'text-green-400' : 'text-red-400',
          )}
          title={result.message}
        >
          {result.message}
        </span>
      )}
      {/* Delete (hidden while publishing — postflare) */}
      {!post.targets.some((t) => t.status === 'PUBLISHING') && (
        <button
          type="button"
          onClick={wrap('delete', () => actions.remove(post))}
          disabled={busy === 'delete'}
          className="flex h-[36px] items-center gap-[8px] rounded-[8px] border border-red-400/30 px-[14px] text-[13px] font-[500] text-red-400 transition hover:bg-red-400/10 disabled:opacity-50"
        >
          {busy === 'delete' && (
            <span className="size-[12px] animate-pulse rounded-full border-[2px] border-red-400/30 border-t-red-400" />
          )}
          {busy === 'delete' ? 'Deleting…' : 'Delete'}
        </button>
      )}
    </>
  );
}
