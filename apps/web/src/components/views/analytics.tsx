'use client';

// NetAmplify Web — Analytics (M7), ported from Postiz
// apps/frontend/src/components/platform-analytics/{platform.analytics.tsx,
// analytics.chart.tsx} + components/analytics/chart.tsx — the chart.js
// usage and chart visual language, on NetAmplify's real publish data.
//
// Ported from postiz (see ADAPTATIONS.md "M7"):
//   - chart.js for every chart, wrapped in react-chartjs-2's <Bar/> (postiz
//     news up DrawChart on a canvas ref directly; react-chartjs-2 is the
//     milestone-required wrapper around the same chart.js);
//   - the postiz chart tokens: dataset colors are the categorical
//     --new-chart-1..6 slots (their per-theme hex values read out of
//     globals.css and passed as constants here), axes use the postiz
//     analytics.chart.tsx tick/grid colors (#999999/#777b7f text,
//     #2b2b2b/#e7e9eb grid) and the postiz tooltip (dark #1e1d1d /
//     light #ffffff, border = grid, cornerRadius 8, padding 10);
//   - maintainAspectRatio:false + responsive (postiz chart sizing), so
//     charts fill their cards and shrink on phones.
//
// Data is REAL ONLY: every number is aggregated client-side from
// GET /api/posts (lib/posts.loadAllPosts — all pages) targets and
// GET /api/connections (the connected-platforms count). The 10-platform
// registry (lib/platforms, X merged to one row) is the only platform list.
//
// HONEST EMPTY STATE: no posts/targets at all → an explicit "No publish
// data yet — schedule your first post" panel and NO charts (a chart of
// zeros would be fake data). A chart renders only when it has at least
// one real data point; otherwise its card says so in plain text.

import { useMemo } from 'react';
import useSWR from 'swr';
import dayjs, { type Dayjs } from 'dayjs';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
  type ChartOptions,
  type TooltipItem,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { api } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import {
  PLATFORM_ROWS,
  platformName,
  type PlatformInfo,
} from '@/lib/platforms';
import { PlatformIcon } from '@/components/PlatformIcon';
import { loadAllPosts, type CalendarPost } from '@/lib/posts';

// register only what the two bar charts use (chart.js tree-shaking)
ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

/** Weeks the published-over-time chart covers. */
const WEEKS = 8;

/**
 * The Postiz categorical chart slots, with the exact per-theme hex values
 * of --new-chart-1..6 read from apps/web/src/app/globals.css. SUCCESS uses
 * slot 1, FAILED slot 2, SKIPPED slot 5 (the slots postiz validates its
 * chart palettes against --new-table-header).
 */
const CHART_SLOTS = {
  dark: [
    '#338ced', // --new-chart-1
    '#e76624', // --new-chart-2
    '#00a888', // --new-chart-3
    '#d28e05', // --new-chart-4
    '#e24d8b', // --new-chart-5
    '#0aac23', // --new-chart-6
  ],
  light: [
    '#257de0', // --new-chart-1
    '#f47230', // --new-chart-2
    '#00b894', // --new-chart-3
    '#f2a600', // --new-chart-4
    '#ee7fac', // --new-chart-5
    '#008a17', // --new-chart-6
  ],
} as const;

const STATUS_COLORS = {
  SUCCESS: 0, // chart slot 1
  FAILED: 1, // chart slot 2
  SKIPPED: 4, // chart slot 5
} as const;

type FinalStatus = 'SUCCESS' | 'FAILED' | 'SKIPPED';

/** Per-platform row aggregated from every post's targets. */
interface PlatformRow {
  platform: PlatformInfo;
  queued: number;
  counts: Record<FinalStatus, number>;
}

function aggregateRows(posts: CalendarPost[]): PlatformRow[] {
  const rows: PlatformRow[] = PLATFORM_ROWS.map((platform) => ({
    platform,
    queued: 0,
    counts: { SUCCESS: 0, FAILED: 0, SKIPPED: 0 },
  }));
  // string-keyed: unknown platform ids simply find no row and are skipped,
  // so only the 10 registry platforms can ever be counted
  const byId = new Map<string, PlatformRow>(
    rows.map((r) => [r.platform.id, r]),
  );
  for (const post of posts) {
    for (const target of post.targets) {
      // X = TWITTER or TWITTER_COOKIE — one row (conventions #1)
      const id =
        target.platform === 'TWITTER_COOKIE' ? 'TWITTER' : target.platform;
      const row = byId.get(id);
      if (!row) continue; // not one of the 10 — dropped
      if (
        target.status === 'SUCCESS' ||
        target.status === 'FAILED' ||
        target.status === 'SKIPPED'
      ) {
        row.counts[target.status] += 1;
      } else {
        row.queued += 1; // QUEUED / PUBLISHING
      }
    }
  }
  return rows;
}

/** The postiz chart chrome (axes + tooltip) per theme. */
function postizChartChrome(mode: 'dark' | 'light') {
  const dark = mode === 'dark';
  return {
    text: dark ? '#999999' : '#777b7f',
    grid: dark ? '#2b2b2b' : '#e7e9eb',
    tooltipBg: dark ? '#1e1d1d' : '#ffffff',
    tooltipTitle: dark ? '#ffffff' : '#000000',
    tooltipBody: dark ? '#9c9c9c' : '#777b7f',
  };
}

export function AnalyticsView() {
  const token = getTokenCookie();
  const { mode } = useTheme();
  const { data: posts, isLoading, error } = useSWR(
    token ? ['analytics-posts', token] : null,
    () => loadAllPosts(token!),
    { revalidateOnFocus: false },
  );
  const { data: connections } = useSWR(
    token ? ['analytics-connections', token] : null,
    () => api.connections.list(token!),
    { revalidateOnFocus: false },
  );

  const slots = CHART_SLOTS[mode];
  const chrome = postizChartChrome(mode);

  const rows = useMemo(() => aggregateRows(posts ?? []), [posts]);
  const withTargets = useMemo(
    () => rows.filter((r) => r.queued + Object.values(r.counts).reduce((a, b) => a + b, 0) > 0),
    [rows],
  );

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          success: acc.success + r.counts.SUCCESS,
          failed: acc.failed + r.counts.FAILED,
          skipped: acc.skipped + r.counts.SKIPPED,
        }),
        { success: 0, failed: 0, skipped: 0 },
      ),
    [rows],
  );

  const targetsTotal = useMemo(
    () =>
      (posts ?? []).reduce((n, p) => n + p.targets.length, 0),
    [posts],
  );

  // last 8 weeks of publishes (targets with publishedAt), oldest → newest
  const weekly = useMemo(() => {
    const buckets: Array<{ start: Dayjs; count: number }> = [];
    const thisWeek = dayjs().startOf('week');
    for (let i = WEEKS - 1; i >= 0; i -= 1) {
      buckets.push({ start: thisWeek.subtract(i, 'week'), count: 0 });
    }
    for (const post of posts ?? []) {
      for (const target of post.targets) {
        if (!target.publishedAt) continue;
        const d = dayjs(target.publishedAt);
        const bucket = buckets.find(
          (b) => !d.isBefore(b.start) && d.isBefore(b.start.add(1, 'week')),
        );
        if (bucket) bucket.count += 1;
      }
    }
    return buckets;
  }, [posts]);
  const weeklyHasData = weekly.some((b) => b.count > 0);

  const breakdownHasData =
    totals.success + totals.failed + totals.skipped > 0;

  // chart.js options — postiz analytics.chart.tsx chrome (per theme)
  const weeklyOptions: ChartOptions<'bar'> = {
    maintainAspectRatio: false,
    responsive: true,
    animation: false,
    interaction: { mode: 'index', intersect: false },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: { color: chrome.text, maxRotation: 0 },
      },
      y: {
        beginAtZero: true,
        grid: { color: chrome.grid },
        border: { display: false },
        ticks: { color: chrome.text, precision: 0 },
      },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: chrome.tooltipBg,
        titleColor: chrome.tooltipTitle,
        bodyColor: chrome.tooltipBody,
        borderColor: chrome.grid,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        displayColors: false,
        callbacks: {
          label: (item: TooltipItem<'bar'>) =>
            `Published posts: ${item.parsed.y}`,
        },
      },
    },
  };

  const breakdownOptions: ChartOptions<'bar'> = {
    indexAxis: 'y',
    maintainAspectRatio: false,
    responsive: true,
    animation: false,
    interaction: { mode: 'index', intersect: false },
    scales: {
      x: {
        stacked: true,
        beginAtZero: true,
        grid: { color: chrome.grid },
        border: { display: false },
        ticks: { color: chrome.text, precision: 0 },
      },
      y: {
        stacked: true,
        grid: { display: false },
        border: { display: false },
        ticks: { color: chrome.text },
      },
    },
    plugins: {
      legend: {
        display: true,
        labels: { color: chrome.text, boxWidth: 10, boxHeight: 10 },
      },
      tooltip: {
        backgroundColor: chrome.tooltipBg,
        titleColor: chrome.tooltipTitle,
        bodyColor: chrome.tooltipBody,
        borderColor: chrome.grid,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        displayColors: false,
        callbacks: {
          label: (item: TooltipItem<'bar'>) =>
            `${item.dataset.label}: ${item.parsed.x}`,
        },
      },
    },
  };

  const connectedCount = useMemo(() => {
    // the M3 dashboard mapping: the 10 rows, X once (TWITTER_COOKIE preferred)
    const byPlatform = new Set((connections ?? []).map((c) => c.platform));
    return PLATFORM_ROWS.filter(
      (p) =>
        byPlatform.has(p.id) ||
        (p.id === 'TWITTER' && byPlatform.has('TWITTER_COOKIE')),
    ).length;
  }, [connections]);

  // -----------------------------------------------------------------------
  // honest states first: loading skeleton, load error, no data at all

  if (isLoading) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <div className="h-[24px] w-[160px] rounded-[6px] bg-newSettings animate-pulse" />
          <div className="grid gap-[16px] grid-cols-2 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]"
              >
                <div className="h-[13px] w-[110px] rounded-[4px] bg-newSettings animate-pulse" />
                <div className="mt-[12px] h-[28px] w-[70px] rounded-[6px] bg-newSettings animate-pulse" />
              </div>
            ))}
          </div>
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
            <div className="h-[15px] w-[180px] rounded-[4px] bg-newSettings animate-pulse" />
            <div className="mt-[16px] h-[240px] rounded-[8px] bg-newSettings animate-pulse" />
          </div>
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
            <div className="h-[15px] w-[200px] rounded-[4px] bg-newSettings animate-pulse" />
            <div className="mt-[16px] h-[220px] rounded-[8px] bg-newSettings animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Analytics
          </h1>
          <div
            role="alert"
            className="rounded-[8px] border border-red-400/40 bg-red-400/10 p-[14px] text-[13px] leading-[1.5] text-red-400"
          >
            Could not load your posts ({error.message}). Refresh the page to
            try again.
          </div>
        </div>
      </div>
    );
  }

  if (!posts || posts.length === 0 || targetsTotal === 0) {
    // HONEST EMPTY STATE — no posts/targets at all, no fake numbers, no charts
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Analytics
          </h1>
          <div className="flex flex-col items-center justify-center gap-[8px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[64px] text-center">
            <p className="text-[15px] font-[600] text-newTextColor">
              No publish data yet — schedule your first post
            </p>
            <p className="max-w-[380px] text-[13px] text-textItemBlur">
              Analytics will show publish results per platform once you have
              scheduled posts.
            </p>
            <a
              href="/compose"
              className="mt-[8px] flex h-[36px] items-center rounded-[8px] bg-btnPrimary px-[14px] text-[13px] font-[600] text-white transition hover:opacity-90"
            >
              Schedule your first post
            </a>
          </div>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // real data

  const card = (label: string, value: number) => (
    <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[8px]">
      <div className="text-[13px] text-textItemBlur">{label}</div>
      <div className="text-[28px] font-[600] text-newTextColor leading-none">
        {value}
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
      <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
        <div>
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Analytics
          </h1>
          <p className="mt-[4px] text-[13px] text-textItemBlur">
            Publish results per platform — {posts.length} post
            {posts.length === 1 ? '' : 's'}, {targetsTotal} target
            {targetsTotal === 1 ? '' : 's'} across the 10 platforms
            {connections
              ? ` (${connectedCount}/10 connected)`
              : ''}
            .
          </p>
        </div>

        {/* overview cards (M3 dashboard pattern) */}
        <div className="grid gap-[16px] grid-cols-2 md:grid-cols-4">
          {card('Published', totals.success)}
          {card('Failed', totals.failed)}
          {card('Skipped', totals.skipped)}
          {card('Scheduled', rows.reduce((n, r) => n + r.queued, 0))}
        </div>

        {/* published over time (last 8 weeks) */}
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <div className="flex items-center justify-between gap-[12px]">
            <h2 className="text-[15px] font-[600] text-newTextColor">
              Published over time
            </h2>
            <span className="text-[13px] text-textItemBlur">
              {weekly[0]?.start.format('MMM D')} –{' '}
              {weekly[weekly.length - 1]?.start.format('MMM D, YYYY')}
            </span>
          </div>
          <div className="h-[280px] mobile:h-[200px]">
            {weeklyHasData ? (
              <Bar
                options={weeklyOptions}
                data={{
                  labels: weekly.map((b) => b.start.format('MMM D')),
                  datasets: [
                    {
                      label: 'Published posts',
                      data: weekly.map((b) => b.count),
                      backgroundColor: slots[STATUS_COLORS.SUCCESS],
                      borderRadius: 4,
                      maxBarThickness: 40,
                    },
                  ],
                }}
              />
            ) : (
              // honest: nothing published in the window — no zero-bars chart
              <div className="flex h-full items-center justify-center rounded-[8px] border border-dashed border-newTableBorder px-[16px] text-center">
                <p className="text-[13px] text-textItemBlur">
                  Nothing published in the last {WEEKS} weeks — publishes will
                  appear here when scheduled posts go out.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* per-platform breakdown: counts + horizontal stacked chart */}
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px] flex flex-col gap-[12px]">
          <h2 className="text-[15px] font-[600] text-newTextColor">
            Per-platform breakdown
          </h2>

          {withTargets.length === 0 ? (
            <p className="py-[16px] text-[13px] text-textItemBlur">
              No targets found on your posts.
            </p>
          ) : (
            <>
              {/* the counts (postiz table rows: bg-newTableHeader header,
                  border-newTableBorder rows) */}
              <div className="overflow-x-auto">
                <div className="min-w-[520px] flex flex-col">
                  <div className="grid grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] gap-x-[12px] items-center h-[40px] rounded-[8px] border border-newTableBorder bg-newTableHeader px-[12px] text-[13px] text-newTableText">
                    <div>Platform</div>
                    <div className="text-center">Published</div>
                    <div className="text-center">Failed</div>
                    <div className="text-center">Skipped</div>
                    <div className="text-center">Scheduled</div>
                  </div>
                  {withTargets.map((row) => (
                    <div
                      key={row.platform.id}
                      className="grid grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] gap-x-[12px] items-center min-h-[52px] border-b border-newTableBorder last:border-b-0 px-[12px] text-[14px] text-newTextColor"
                    >
                      <div className="flex min-w-0 items-center gap-[10px]">
                        <PlatformIcon
                          identifier={row.platform.icon}
                          size={20}
                          className="h-[20px] w-[20px] shrink-0 rounded-[4px]"
                        />
                        <span className="truncate font-[500]">
                          {platformName(row.platform.id)}
                        </span>
                      </div>
                      <div className="text-center tabular-nums">
                        {row.counts.SUCCESS}
                      </div>
                      <div
                        className={
                          row.counts.FAILED > 0
                            ? 'text-center tabular-nums text-red-400'
                            : 'text-center tabular-nums'
                        }
                      >
                        {row.counts.FAILED}
                      </div>
                      <div className="text-center tabular-nums">
                        {row.counts.SKIPPED}
                      </div>
                      <div className="text-center tabular-nums text-textItemBlur">
                        {row.queued}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="h-[260px] mobile:h-[200px]">
                {breakdownHasData ? (
                  <Bar
                    options={breakdownOptions}
                    data={{
                      labels: withTargets.map((r) =>
                        platformName(r.platform.id),
                      ),
                      datasets: ([
                        ['SUCCESS', 'Published'],
                        ['FAILED', 'Failed'],
                        ['SKIPPED', 'Skipped'],
                      ] as const).map(([status, label]) => ({
                        label,
                        data: withTargets.map((r) => r.counts[status]),
                        backgroundColor: slots[STATUS_COLORS[status]],
                        borderRadius: 4,
                        maxBarThickness: 24,
                      })),
                    }}
                  />
                ) : (
                  // honest: all queued, nothing final yet
                  <div className="flex h-full items-center justify-center rounded-[8px] border border-dashed border-newTableBorder px-[16px] text-center">
                    <p className="text-[13px] text-textItemBlur">
                      Nothing published, failed or skipped yet —{' '}
                      {rows.reduce((n, r) => n + r.queued, 0)} target
                      {rows.reduce((n, r) => n + r.queued, 0) === 1
                        ? ' is'
                        : 's are'}{' '}
                      still queued.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
