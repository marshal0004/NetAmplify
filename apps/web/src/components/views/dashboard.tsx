'use client';

// NetAmplify Web — Dashboard (M3).
//
// Overview of the user's real publishing state: upcoming posts, posts
// published this week, connected platforms (N of the 10, with progress —
// the M2 Connect Checklist pattern) and the next few upcoming posts
// (PostRow, the postflare-ported row). Every number comes from the backend;
// loading shows skeletons and empty states are honest (no fake numbers).
//
// Visual language is Postiz's (cards: bg-newBgColorInner rounded-[12px]
// border-newTableBorder; progress bar like the M2 connections page).

import { useMemo, type ReactNode } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import Link from 'next/link';
import dayjs from 'dayjs';
import { api, type Connection } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import { PLATFORM_ROWS, platformIcon, platformName } from '@/lib/platforms';
import { PlatformIcon } from '@/components/PlatformIcon';
import { PostRow } from '@/components/posts/post-row';
import {
  isUpcoming,
  loadAllPosts,
  postDate,
  postState,
  type CalendarPost,
} from '@/lib/posts';

// card skeletons — same visual language (bg-newSettings pulse)
const CardSkeleton = () => (
  <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
    <div className="h-[13px] w-[110px] rounded-[4px] bg-newSettings animate-pulse" />
    <div className="mt-[12px] h-[28px] w-[70px] rounded-[6px] bg-newSettings animate-pulse" />
  </div>
);

const OverviewCard = ({
  label,
  value,
  children,
}: {
  label: string;
  value: string | number;
  children?: ReactNode;
}) => (
  <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[8px]">
    <div className="text-[13px] text-textItemBlur">{label}</div>
    <div className="text-[28px] font-[600] text-newTextColor leading-none">
      {value}
    </div>
    {children}
  </div>
);

export function DashboardView() {
  const token = getTokenCookie();

  const { data: posts, isLoading: postsLoading } = useSWR(
    token ? ['dashboard-posts', token] : null,
    () => loadAllPosts(token!),
    { revalidateOnFocus: false },
  );
  const { data: connections, isLoading: connectionsLoading } = useSWR(
    token ? ['dashboard-connections', token] : null,
    () => api.connections.list(token!),
    { revalidateOnFocus: false },
  );

  // Connected platforms — the M2 Connect Checklist row mapping: the 10
  // display rows, X shown once (TWITTER_COOKIE preferred).
  const connected = useMemo(() => {
    const byPlatform = new Map<string, Connection>();
    for (const c of connections || []) {
      const prev = byPlatform.get(c.platform);
      // keep the connected variant when both exist
      if (!prev || prev.platformUsername === null) {
        byPlatform.set(c.platform, c);
      }
    }
    return PLATFORM_ROWS.map((p) => {
      const conn =
        p.id === 'TWITTER'
          ? byPlatform.get('TWITTER_COOKIE') ?? byPlatform.get('TWITTER')
          : byPlatform.get(p.id);
      return { platform: p, conn };
    }).filter((r) => r.conn && r.conn.platformUsername !== null);
  }, [connections]);

  const upcoming = useMemo(
    () =>
      (posts || [])
        .filter(isUpcoming)
        .sort((a, b) => postDate(a).valueOf() - postDate(b).valueOf()),
    [posts],
  );

  const publishedThisWeek = useMemo(() => {
    const weekStart = dayjs().startOf('isoWeek');
    return (posts || []).filter((p) =>
      p.targets.some(
        (t) =>
          t.publishedAt && dayjs(t.publishedAt).isAfter(weekStart),
      ),
    ).length;
  }, [posts]);

  if (postsLoading || connectionsLoading) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <div className="h-[24px] w-[140px] rounded-[6px] bg-newSettings animate-pulse" />
          <div className="grid gap-[16px] md:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
            <div className="h-[13px] w-[160px] rounded-[4px] bg-newSettings animate-pulse" />
            <div className="mt-[12px] flex flex-col gap-[10px]">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[54px] rounded-[10px] bg-newSettings animate-pulse"
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
      <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
        <div>
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Dashboard
          </h1>
          <p className="mt-[4px] text-[13px] text-textItemBlur">
            Your publishing at a glance — scheduled posts, what went out this
            week and which platforms are live.
          </p>
        </div>

        {/* Overview cards */}
        <div className="grid gap-[16px] md:grid-cols-3">
          <OverviewCard
            label="Upcoming posts"
            value={upcoming.length}
          />
          <OverviewCard
            label="Published this week"
            value={publishedThisWeek}
          />
          <OverviewCard
            label="Connected platforms"
            value={`${connected.length}/${PLATFORM_ROWS.length}`}
          >
            <div className="flex items-center gap-[12px]">
              <div className="h-[8px] flex-1 overflow-hidden rounded-full bg-newColColor">
                <div
                  className="h-full rounded-full bg-btnPrimary transition-all"
                  style={{
                    width: `${(connected.length / PLATFORM_ROWS.length) * 100}%`,
                  }}
                />
              </div>
              {connected.length > 0 && (
                <div className="flex items-center gap-[4px]">
                  {connected.slice(0, 5).map(({ platform }) => (
                    <PlatformIcon
                      key={platform.id}
                      identifier={platformIcon(platform.id)}
                      size={16}
                      className="w-[16px] h-[16px]"
                    />
                  ))}
                  {connected.length > 5 && (
                    <span className="text-[11px] text-textItemBlur">
                      +{connected.length - 5}
                    </span>
                  )}
                </div>
              )}
            </div>
            {connected.length < PLATFORM_ROWS.length && (
              <Link
                href="/connections"
                className="text-[12px] text-btnPrimary hover:underline"
              >
                Connect the remaining {PLATFORM_ROWS.length - connected.length}{' '}
                {PLATFORM_ROWS.length - connected.length === 1
                  ? 'platform'
                  : 'platforms'}
              </Link>
            )}
          </OverviewCard>
        </div>

        {/* Next upcoming posts */}
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <div className="flex items-center justify-between gap-[12px]">
            <h2 className="text-[15px] font-[600] text-newTextColor">
              Next upcoming posts
            </h2>
            <div className="flex items-center gap-[12px]">
              {/* M5: the composer route (postiz launches.component.tsx keeps a
                  create-post affordance above the calendar column) */}
              <Link
                href="/compose"
                className="flex h-[36px] items-center rounded-[8px] bg-btnPrimary px-[14px] text-[13px] font-[600] text-white hover:opacity-90"
              >
                New post
              </Link>
              <Link
                href="/calendar"
                className="text-[13px] text-btnPrimary hover:underline"
              >
                View calendar →
              </Link>
            </div>
          </div>

          {upcoming.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-[8px] py-[32px]">
              <p className="text-[14px] text-textItemBlur">
                No upcoming posts. Publish a PostCard to schedule it.
              </p>
              {connected.length === 0 && (
                <Link
                  href="/connections"
                  className="text-[13px] font-[600] px-[12px] py-[6px] rounded-[8px] bg-btnPrimary text-btnText hover:opacity-90"
                >
                  Connect a platform to start
                </Link>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-[6px]">
              {upcoming.slice(0, 5).map((post: CalendarPost) => (
                <PostRow
                  key={post.id}
                  post={post}
                  meta={`in ${postDate(post).fromNow(true)}`}
                  className={clsx(postState(post) === 'ERROR' && 'ring-1 ring-red-500/40')}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
