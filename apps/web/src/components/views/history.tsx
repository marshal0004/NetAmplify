'use client';

// NetAmplify Web — History (M4), ported from postflare
// src/pages/PostsPage.tsx (363 lines): the page header, the status filter
// chips with live counts, the search box, the platform filter select, the
// post rows, the loading skeletons and the honest empty state. Rows open
// the PostDrawer port (@/components/posts/post-drawer).
//
// Adapted to NetAmplify's real surfaces (see ADAPTATIONS.md "M4"):
//   - data: postflare loads /posts (limit 1000, account filter) via its
//     useFetch cache; NetAmplify's GET /api/posts has no date/account
//     params, so the page loads every page once (lib/posts.
//     loadAllPostsChecked — same loop the M3 calendar uses) and filters
//     client-side.
//   - statuses: postflare chips (All/Scheduled/Drafts/Published/Needs
//     check/Failed/Cancelled) map onto our derived postState: All/Scheduled/
//     Published/Failed + CANCELLED for all-SKIPPED (quota) posts — drafts
//     and needs_check have no NetAmplify equivalent, cancelling deletes.
//   - the account/playbook filters → ONE platform Select whose options come
//     ONLY from @/lib/platforms PLATFORM_ROWS (10 platforms, X once); a
//     post matches X through its TWITTER or TWITTER_COOKIE target.
//   - search: over the PostCard title, the target platform names and target
//     error text (postflare searched content/account names/thread).
//   - rows: postflare renders its own table + mobile rows; this port uses
//     the M3 PostRow (already responsive) with the M4 `onOpen` hook that
//     opens the PostDrawer — postflare rows called usePostDrawer the same
//     way.
//   - NEW guard (task requirement): the Vite History bug "total=29,
//     items=[]" renders an explicit inline warning instead of a silent
//     empty list (loadAllPostsChecked.totalWithoutItems).
//   - postflare's table had no pagination (it showed up to 1000 rows);
//     this port shows 20 rows at a time with a "Load more" button (task
//     requirement) and keeps the "Showing the latest 1000 posts." note.
//   - styling: postflare zinc-*/brand-* classes → Postiz tokens; chips use
//     the postiz list-state segmented-control pattern (CONVENTIONS.md #6).
//   - dropped (no NetAmplify surface): New post button + composer (M5),
//     row-level actions (they live in the drawer), media icons (PostCard
//     media is not in the posts projection), grouped account posts.

import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { getTokenCookie } from '@/lib/auth';
import { PLATFORM_ROWS, platformName } from '@/lib/platforms';
import { PlatformIcon } from '@/components/PlatformIcon';
import { PostRow } from '@/components/posts/post-row';
import {
  PostDrawerProvider,
  usePostDrawer,
} from '@/components/posts/post-drawer';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  loadAllPostsChecked,
  postDate,
  postFilterState,
  postTitle,
  type CalendarPost,
  type PostFilterState,
} from '@/lib/posts';

/** How many rows render before "Load more". */
const PAGE_SIZE = 20;

const FILTERS: Array<{ value: '' | PostFilterState; label: string }> = [
  { value: '', label: 'All' },
  { value: 'QUEUED', label: 'Scheduled' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'ERROR', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function HistoryView() {
  const token = getTokenCookie();
  const [status, setStatus] = useState<'' | PostFilterState>('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [q, setQ] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);

  // Every page once (the M3 loadAllPosts loop, checked for the
  // total>0-but-empty bug shape) — GET /api/posts has no account/date
  // params to filter server-side like postflare did.
  const { data, isLoading, mutate } = useSWR(
    token ? ['history-posts', token] : null,
    () => loadAllPostsChecked(token!),
    { revalidateOnFocus: false },
  );
  const posts = useMemo(() => data?.posts ?? [], [data]);

  // reset "Load more" when the filters change
  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [status, platformFilter, q]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of posts) {
      const s = postFilterState(p);
      c[s] = (c[s] ?? 0) + 1;
    }
    return c;
  }, [posts]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return posts.filter((p) => {
      if (status && postFilterState(p) !== status) return false;
      if (platformFilter) {
        // X row matches TWITTER or TWITTER_COOKIE targets (X shown once).
        const matches = p.targets.some(
          (t) =>
            t.platform === platformFilter ||
            (platformFilter === 'TWITTER' && t.platform === 'TWITTER_COOKIE'),
        );
        if (!matches) return false;
      }
      if (!needle) return true;
      const haystack = [
        postTitle(p),
        ...p.targets.map((t) => platformName(t.platform)),
        ...p.targets.map((t) => t.error ?? ''),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [posts, status, platformFilter, q]);

  const shown = filtered.slice(0, visible);

  const clearFilters = () => {
    setStatus('');
    setPlatformFilter('');
    setQ('');
  };

  return (
    <PostDrawerProvider onChanged={() => void mutate()}>
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          {/* PageHeader (postflare) */}
          <div>
            <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
              History
            </h1>
            <p className="mt-[4px] text-[13px] text-textItemBlur">
              Everything you have scheduled and published, per platform.
            </p>
          </div>

          {/* filters: status chips + search + platform select */}
          <div className="flex flex-col gap-[12px] lg:flex-row lg:items-center">
            {/* postiz list-state segmented chips (filters.tsx pattern) */}
            <div
              role="group"
              aria-label="Filter posts by status"
              className="flex items-center gap-[1px] overflow-x-auto rounded-[8px] border border-newTableBorder bg-newTableBorder"
            >
              {FILTERS.map((f) => {
                const n = f.value ? (counts[f.value] ?? 0) : posts.length;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setStatus(f.value)}
                    aria-pressed={status === f.value}
                    className={clsx(
                      'flex shrink-0 cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[6px] px-[12px] pb-[5px] pt-[6px] text-[13px] font-[500] transition min-w-[80px] justify-center mobile:min-w-fit mobile:px-[8px]',
                      status === f.value
                        ? 'bg-boxFocused text-textItemFocused'
                        : 'text-newTextColor hover:bg-boxHover',
                    )}
                  >
                    {f.label}
                    {data && (
                      <span
                        className={clsx(
                          'text-[11px] tabular-nums',
                          status === f.value
                            ? 'opacity-70'
                            : 'text-textItemBlur',
                          f.value === 'ERROR' &&
                            n > 0 &&
                            status !== f.value &&
                            'text-red-400',
                        )}
                      >
                        {n}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 gap-[8px] lg:justify-end">
              {/* search (postflare Search icon + Input) */}
              <div className="relative flex-1 lg:max-w-[240px]">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden
                  className="pointer-events-none absolute left-[12px] top-1/2 h-[16px] w-[16px] -translate-y-1/2 text-textItemBlur"
                >
                  <circle
                    cx="7"
                    cy="7"
                    r="4.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M10.5 10.5L14 14"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search posts…"
                  className="pl-[36px]"
                  aria-label="Search posts"
                />
              </div>
              {/* platform filter — ONLY the 10 registry rows, X once */}
              <Select
                value={platformFilter}
                onChange={setPlatformFilter}
                placeholder="All platforms"
                aria-label="Filter posts by platform"
                className="w-[180px]"
                options={[
                  { value: '', label: 'All platforms' },
                  ...PLATFORM_ROWS.map((p) => ({
                    value: p.id,
                    label: p.name,
                    icon: (
                      <PlatformIcon
                        identifier={p.icon}
                        size={16}
                        className="h-[16px] w-[16px] rounded-[3px]"
                        iconClassName="rounded-[3px]"
                      />
                    ),
                  })),
                ]}
              />
            </div>
          </div>

          {/* the list card (postflare Card) */}
          <div className="overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
            {isLoading ? (
              // skeleton rows (postflare: 6 shimmer rows)
              <div className="flex flex-col">
                {Array.from({ length: 6 }, (_, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-[10px] px-[10px] py-[10px]"
                  >
                    <div className="mt-[2px] flex shrink-0 gap-[4px]">
                      <div className="h-[20px] w-[20px] rounded-[4px] bg-newSettings animate-pulse" />
                      <div className="h-[20px] w-[20px] rounded-[4px] bg-newSettings animate-pulse" />
                    </div>
                    <div className="flex-1 space-y-[6px] pt-[2px]">
                      <div className="h-[14px] w-2/3 rounded-[4px] bg-newSettings animate-pulse" />
                      <div className="h-[12px] w-1/4 rounded-[4px] bg-newSettings animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : posts.length === 0 && data?.totalWithoutItems ? (
              // the old "total=29, items=[]" bug, made impossible to miss
              <div
                role="alert"
                className="m-[16px] rounded-[8px] border border-red-400/40 bg-red-400/10 p-[14px] text-[13px] leading-[1.5] text-red-400"
              >
                The API reported {data.total} post
                {data.total === 1 ? '' : 's'} but returned an empty list —
                the posts exist but did not load (the old &quot;total with no
                items&quot; bug). Refresh the page; if it persists, the
                backend list endpoint is failing for your account.
              </div>
            ) : !filtered.length ? (
              // honest empty state (postflare EmptyState)
              <div className="flex flex-col items-center justify-center gap-[8px] px-[16px] py-[48px] text-center">
                <p className="text-[15px] font-[600] text-newTextColor">
                  {posts.length
                    ? 'No posts match your filters'
                    : 'No posts yet'}
                </p>
                <p className="max-w-[360px] text-[13px] text-textItemBlur">
                  {posts.length
                    ? 'Try another status, platform or search.'
                    : 'Publish a PostCard to a platform and it will show up here with its full publish log.'}
                </p>
                {posts.length > 0 && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-[4px] rounded-[8px] border border-newTableBorder px-[14px] py-[8px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <>
                <HistoryList posts={shown} />
                {filtered.length > visible && (
                  <div className="flex justify-center border-t border-newTableBorder py-[12px]">
                    <button
                      type="button"
                      onClick={() => setVisible((v) => v + PAGE_SIZE)}
                      className="rounded-[8px] border border-newTableBorder px-[14px] py-[8px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
                    >
                      Load more ({filtered.length - visible} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {posts.length >= 1000 && (
            <p className="text-center text-[12px] text-textItemBlur">
              Showing the latest 1000 posts.
            </p>
          )}
        </div>
      </div>
    </PostDrawerProvider>
  );
}

/** The row list — a child of PostDrawerProvider so rows can open it. */
function HistoryList({ posts }: { posts: CalendarPost[] }) {
  const { openPost } = usePostDrawer();
  return (
    <div className="flex flex-col">
      {posts.map((p) => (
        <PostRow
          key={p.id}
          post={p}
          onOpen={(post) => openPost(post.id)}
          meta={postDate(p).fromNow()}
        />
      ))}
    </div>
  );
}
