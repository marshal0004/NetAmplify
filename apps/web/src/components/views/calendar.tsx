'use client';

// NetAmplify Web — Calendar (M3), ported from Postiz
// apps/frontend/src/components/launches/calendar.tsx (1683 lines) +
// calendar.context.tsx (the data context) + filters.tsx (the header) +
// launches.component.tsx (the page column) — merged into this one view file
// (the milestone's file list names a single calendar view).
//
// The port is structural: month grid, week view, day view, list view, the
// Filters header (view switcher + prev/next/today + list state/pager), the
// now-lines, drag & drop rescheduling and every visual class are Postiz's.
// Adapted to NetAmplify's real data/API surface (see ADAPTATIONS.md "M3"):
//   - data: postiz fetches /posts?display&startDate&endDate per range with
//     integrations per post; NetAmplify's GET /api/posts has no date-range
//     params, so the context loads all pages once (lib/posts.loadAllPosts)
//     and every view filters client-side. Posts carry targets[] (platform,
//     status, platformPostUrl) + the additive postCardId/postCard linkage.
//   - dates: Post.scheduledAt (null when published immediately) with
//     createdAt as fallback replaces postiz's post.publishDate.
//   - state: derived from target statuses (ERROR/PUBLISHED/QUEUED) replaces
//     postiz's post.state.
//   - drag & drop: react-dnd as in postiz; the drop calls PATCH /api/posts/:id
//     (api.publish.reschedule) optimistically with rollback + inline error.
//   - dropped (no NetAmplify equivalent yet): i18n (useT → English strings),
//     organizations/customer filter, channel posting times, sets, tags,
//     add/edit composer modal, statistics/debug/duplicate/preview modals,
//     recurring posts (intervalInDays), toasts (inline error banner instead).
//   - react-use-cookie → local document.cookie hook (theme.tsx precedent).

import React, {
  createContext,
  FC,
  Fragment,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import weekOfYear from 'dayjs/plugin/weekOfYear';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import utcPlugin from 'dayjs/plugin/utc';
import timezonePlugin from 'dayjs/plugin/timezone';
import isSameOrAfter from 'dayjs/plugin/isSameOrAfter';
import isSameOrBefore from 'dayjs/plugin/isSameOrBefore';
import { useDrag, useDrop, DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { groupBy, sortBy } from 'lodash';
import clsx from 'clsx';
import useSWR from 'swr';
import { useRouter } from 'next/navigation';
import { api, type Connection } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import { getTimezone } from '@/lib/timezone';
import { PLATFORMS, platformIcon, platformName } from '@/lib/platforms';
import { isBrandMark, PlatformIcon } from '@/components/PlatformIcon';
import { ChevronUpIcon, CrossIcon } from '@/components/ui/icons';
import { PostRow } from '@/components/posts/post-row';
import { usePostDrawer } from '@/components/posts/post-drawer';
import { ComposerModal } from '@/components/composer/composer-modal';
import {
  isUpcoming,
  loadAllPosts,
  postDate,
  postState,
  postTitle,
  type CalendarPost,
  type PostViewState,
} from '@/lib/posts';

// Extend dayjs with necessary plugins (postiz calendar.tsx:70-73 + the utc
// plugin its set.timezone helper loaded). The timezone plugin powers the
// user's saved IANA zone (Settings → Timezone): CalendarProvider re-seats
// dayjs's default zone on mount, so newDayjs/fromUtc render in the user's
// timezone — the postiz set.timezone behavior without its custom zoned plugin.
dayjs.extend(isoWeek);
dayjs.extend(weekOfYear);
dayjs.extend(localizedFormat);
dayjs.extend(utcPlugin);
dayjs.extend(timezonePlugin);
dayjs.extend(isSameOrAfter);
dayjs.extend(isSameOrBefore);

// postiz set.timezone helpers — the user's saved IANA zone (Settings →
// Timezone; lib/timezone.ts port) is re-seated as dayjs's default zone on
// provider mount, so newDayjs parses/renders in the user's timezone and
// fromUtc parses the backend's Z-suffixed ISO strings into it.
const newDayjs = (config?: string | number | Dayjs | Date | null): Dayjs =>
  dayjs(config ?? undefined);
const fromUtc = (config?: string | null): Dayjs => dayjs(config ?? undefined);

// postiz helpers/isuscitizen.utils.tsx — ported verbatim (12h vs 24h clocks).
const isUSCitizen = () => {
  if (typeof window === 'undefined') return false;
  const userLanguage =
    localStorage.getItem('isUS') ||
    ((navigator.language || (navigator.languages || [''])[0]).startsWith('en-US')
      ? 'US'
      : 'GLOBAL');
  return userLanguage === 'US';
};

// react-use-cookie stand-in for the calendar-display preference (postiz
// calendar.context.tsx:179) — same read/write behavior via document.cookie
// (theme.tsx precedent; the dependency is not installed in apps/web).
function getCookieValue(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(
    new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'),
  );
  return match ? decodeURIComponent(match[1]) : undefined;
}
function useCookieValue(name: string, initial: string) {
  const [value, setValue] = useState(() => getCookieValue(name) ?? initial);
  const set = useCallback(
    (next: string) => {
      document.cookie = `${name}=${next}; path=/; max-age=31536000; samesite=lax`;
      setValue(next);
    },
    [name],
  );
  return [value, set] as const;
}

const convertTimeFormatBasedOnLocality = (time: number) => {
  if (isUSCitizen()) {
    return `${time === 12 ? 12 : time % 12}:00 ${time >= 12 ? 'PM' : 'AM'}`;
  } else {
    return `${time}:00`;
  }
};

export const hours = Array.from({ length: 24 }, (_, i) => i);

// The postiz list-state filter, minus 'draft' — NetAmplify posts have no
// draft state (a post is queued the moment it is created).
export type ListStateFilter = 'all' | 'scheduled' | 'published';

// postiz's Integrations (calendar.context.tsx:100), derived here from the
// user's connections: no posting times and no account avatars exist in
// NetAmplify, so `time` is empty (no phantom day-view slots) and `picture`
// stays '' (the views render the platform mark instead).
interface NetIntegration {
  id: string;
  name: string;
  identifier: string;
  picture: string;
  time: { time: number }[];
}

// ---------------------------------------------------------------------------
// Calendar context (ported from postiz calendar.context.tsx)
// ---------------------------------------------------------------------------

export interface CalendarContextValue {
  startDate: string;
  endDate: string;
  loading: boolean;
  integrations: NetIntegration[];
  posts: CalendarPost[];
  postDates: Map<object, Dayjs>;
  reloadCalendarView: () => void;
  display: 'week' | 'month' | 'day' | 'list';
  setFilters: (filters: {
    startDate: string;
    endDate: string;
    display: 'week' | 'month' | 'day' | 'list';
  }) => void;
  changeDate: (id: string, date: Dayjs) => void;
  // list view
  listPosts: CalendarPost[];
  listPage: number;
  listTotalPages: number;
  setListPage: (page: number) => void;
  listState: ListStateFilter;
  setListState: (state: ListStateFilter) => void;
  currentHour: Dayjs;
  error: string | null;
  clearError: () => void;
  /** postiz toasts errors; NetAmplify renders them inline (shell.tsx note). */
  showError: (message: string) => void;
  /** M5: open the composer (the postiz add/edit modal) on a calendar slot. */
  openComposer: (date?: Dayjs) => void;
}

export const CalendarContext = createContext<CalendarContextValue>({
  startDate: dayjs().startOf('isoWeek').format('YYYY-MM-DD'),
  endDate: dayjs().endOf('isoWeek').format('YYYY-MM-DD'),
  loading: true,
  integrations: [],
  posts: [],
  postDates: new Map(),
  reloadCalendarView: () => {},
  display: 'week',
  setFilters: () => {},
  changeDate: () => {},
  listPosts: [],
  listPage: 0,
  listTotalPages: 0,
  setListPage: () => {},
  listState: 'all',
  setListState: () => {},
  currentHour: dayjs().startOf('hour'),
  error: null,
  clearError: () => {},
  showError: () => {},
  openComposer: () => {},
});

export const useCalendar = () => useContext(CalendarContext);

// The current time rounded down to the unit. It checks on every minute, so it
// also catches up within a minute after the computer wakes up from sleep.
// (postiz calendar.context.tsx:155)
export const useNow = (unit: 'minute' | 'hour' = 'minute') => {
  const [now, setNow] = useState(() => dayjs().startOf(unit).valueOf());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const tick = () => {
      // same number = no re-render, so the hour clock only renders once an hour
      setNow(dayjs().startOf(unit).valueOf());
      timeout = setTimeout(tick, 60000 - (Date.now() % 60000));
    };
    tick();
    return () => clearTimeout(timeout);
  }, [unit]);
  return useMemo(() => dayjs(now), [now]);
};

// Helper function to get start and end dates based on display type (postiz)
function getDateRange(
  display: 'day' | 'week' | 'month' | 'list',
  referenceDate?: string,
) {
  const date = referenceDate ? newDayjs(referenceDate) : newDayjs();

  switch (display) {
    case 'day':
      return {
        startDate: date.format('YYYY-MM-DD'),
        endDate: date.format('YYYY-MM-DD'),
      };
    case 'week':
      return {
        startDate: date.startOf('isoWeek').format('YYYY-MM-DD'),
        endDate: date.endOf('isoWeek').format('YYYY-MM-DD'),
      };
    case 'month':
      return {
        startDate: date.startOf('month').format('YYYY-MM-DD'),
        endDate: date.endOf('month').format('YYYY-MM-DD'),
      };
    case 'list':
      return {
        startDate: date.format('YYYY-MM-DD'),
        endDate: date.format('YYYY-MM-DD'),
      };
  }
}

export const CalendarProvider: FC<{
  children: ReactNode;
}> = ({ children }) => {
  const token = getTokenCookie();

  // Render every date in the user's saved IANA zone (lib/timezone.ts —
  // bootstrapped by AuthProvider before any (app) route mounts).
  useEffect(() => {
    dayjs.tz.setDefault(getTimezone());
  }, []);

  // M5: the add/edit composer modal state (postiz opens the AddEditModal
  // from the calendar slots; the provider owns it so every cell reaches it)
  const [composer, setComposer] = useState<{ date?: Dayjs } | null>(null);
  const openComposer = useCallback(
    (date?: Dayjs) => setComposer({ date }),
    []
  );

  // postiz toasts errors; NetAmplify renders them inline (shell.tsx note) —
  // the context carries the error slot the views render as a banner
  const [error, setError] = useState<string | null>(null);
  const showError = useCallback((message: string) => {
    setError(message);
  }, []);
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // A 7-column week doesn't fit a phone, so default small screens (tailwind
  // `mobile`) to the day view (postiz calendar.context.tsx:178)
  const [displaySaved, setDisplaySaved] = useCookieValue(
    'calendar-display',
    typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 1025px)').matches
      ? 'day'
      : 'week',
  );

  const [filters, setFiltersState] = useState(() => {
    const initialRange = getDateRange(
      displaySaved as 'day' | 'week' | 'month',
    );
    return {
      startDate: initialRange.startDate,
      endDate: initialRange.endDate,
      display: displaySaved as 'week' | 'month' | 'day' | 'list',
    };
  });

  // List view state (postiz) — page + state filter, reset together
  const [listPage, setListPage] = useState(0);
  const [listState, setListStateRaw] = useState<ListStateFilter>('all');
  const setListState = useCallback((next: ListStateFilter) => {
    setListStateRaw(next);
    setListPage(0);
  }, []);

  // One fetch of every post page; the views filter client-side (the backend
  // list endpoint takes no date range). Same SWR posture as postiz: hourly
  // refresh, no refocus revalidation.
  const {
    data: allPosts,
    isLoading: postsLoading,
    mutate: mutatePosts,
  } = useSWR(
    token ? ['calendar-posts', token] : null,
    () => loadAllPosts(token!),
    {
      refreshInterval: 3600000,
      refreshWhenOffline: false,
      refreshWhenHidden: false,
      revalidateOnFocus: false,
    },
  );

  // Connections for the per-user platform display — filtered to ONLY the
  // 10 NetAmplify platforms, one X row (TWITTER_COOKIE preferred).
  const { data: connections } = useSWR(
    token ? ['calendar-connections', token] : null,
    () => api.connections.list(token!),
    { revalidateOnFocus: false },
  );

  const integrations = useMemo(() => {
    const byDisplay = new Map<string, Connection>();
    for (const c of connections || []) {
      if (!PLATFORMS.some((p) => p.id === c.platform)) continue;
      if (c.platformUsername === null) continue; // not usable yet
      const key = c.platform === 'TWITTER' ? 'TWITTER_COOKIE' : c.platform;
      const prev = byDisplay.get(key);
      if (!prev || prev.platform !== 'TWITTER_COOKIE') {
        byDisplay.set(key, c);
      }
    }
    return Array.from(byDisplay.values()).map((c) => ({
      id: c.id,
      name: platformName(c.platform),
      identifier: platformIcon(c.platform),
      picture: '', // NetAmplify connections have no account avatar
      time: [] as { time: number }[], // and no posting times
    }));
  }, [connections]);

  const [internalData, setInternalData] = useState<CalendarPost[]>([]);
  useEffect(() => {
    if (allPosts) {
      setInternalData(allPosts);
    }
  }, [allPosts]);

  const posts = postsLoading ? [] : internalData;

  // every calendar cell looks for its posts in the whole list, so the dates
  // are parsed once here instead of in each cell (postiz)
  const postDates = useMemo(
    () =>
      new Map<object, Dayjs>(
        internalData.map((post) => [post, postDate(post)] as const),
      ),
    [internalData],
  );

  const changeDate = useCallback((id: string, date: Dayjs) => {
    // optimistic reschedule — the PATCH refetch (or rollback) follows
    setInternalData((d) =>
      d.map((post) =>
        post.id === id ? { ...post, scheduledAt: date.toISOString() } : post,
      ),
    );
  }, []);

  const setFilters = useCallback(
    (newFilters: {
      startDate: string;
      endDate: string;
      display: 'week' | 'month' | 'day' | 'list';
    }) => {
      setDisplaySaved(newFilters.display);
      setFiltersState(newFilters);
      // postiz clears the internal data (its fetch is per-range); NetAmplify's
      // posts are range-independent, so the data stays.
      if (newFilters.display === 'list') {
        setListPage(0);
      }
    },
    [setDisplaySaved],
  );

  const reloadCalendarView = useCallback(() => {
    mutatePosts();
  }, [mutatePosts]);

  // List view data — the state filter + 100/page, all client-side over the
  // same posts the calendar uses (postiz paginates server-side).
  const listPostsFiltered = useMemo(() => {
    switch (listState) {
      case 'scheduled':
        return posts.filter((p) => postState(p) === 'QUEUED');
      case 'published':
        return posts.filter((p) => postState(p) === 'PUBLISHED');
      default:
        return posts;
    }
  }, [posts, listState]);

  const listTotalPages = Math.ceil(listPostsFiltered.length / 100) || 1;
  const listPosts = useMemo(
    () =>
      listPostsFiltered.slice(listPage * 100, listPage * 100 + 100),
    [listPostsFiltered, listPage],
  );

  const loading = postsLoading;

  // one clock for every calendar cell, instead of a timer per cell (postiz)
  const currentHour = useNow('hour');

  const value: CalendarContextValue = {
    ...filters,
    posts,
    postDates,
    loading,
    integrations,
    setFilters,
    changeDate,
    reloadCalendarView,
    listPosts,
    listPage,
    listTotalPages,
    setListPage,
    listState,
    setListState,
    currentHour,
    error,
    clearError,
    showError,
    openComposer,
  };

  // open the shared PostDrawer (mounted at the app shell) — the calendar's
  // composer opens it after a publish, and CalendarItem opens it on click.
  const { openPost: openDrawer } = usePostDrawer();

  return (
    <CalendarContext.Provider value={value}>
      {children}
      {/* M5: the composer modal the calendar slots open (postiz opens the
          AddEditModal per slot; a publish refreshes the calendar posts).
          Conditionally mounted so each open gets a fresh editor instance —
          tiptap content is set at creation (postiz mounts per open too). */}
      {composer !== null && (
        <ComposerModal
          open
          date={composer?.date}
          onClose={() => setComposer(null)}
          onPublished={(postId) => {
            setComposer(null);
            reloadCalendarView();
            openDrawer(postId);
          }}
        />
      )}
    </CalendarContext.Provider>
  );
};

// ---------------------------------------------------------------------------
// Calendar views (ported from postiz calendar.tsx)
// ---------------------------------------------------------------------------

// The current time badge at the start of the now line
const NowTime: FC<{ time: string }> = ({ time }) => (
  <div className="rounded-[6px] bg-newTableTextFocused px-[6px] text-[12px] leading-[20px] font-[500] text-black whitespace-nowrap">
    {time}
  </div>
);

// Current time line across the week. It ticks on its own so the grid doesn't
// re-render every minute. (postiz calendar.tsx:114)
const WeekNowLine: FC<{ days: Dayjs[] }> = ({ days }) => {
  const now = useNow();
  const todayIndex = days.findIndex((day) => day.isSame(now, 'day'));
  if (todayIndex === -1) {
    return null;
  }

  const gridRow = `${now.hour() + 2} / ${now.hour() + 3}`;
  const top = `${(now.minute() / 60) * 100}%`;
  return (
    <>
      {/* covers this hour's label with the calendar background, the time takes its place */}
      <div
        className="absolute inset-0 bg-newBgColorInner pointer-events-none"
        style={{ gridColumn: '1 / 2', gridRow }}
      >
        <div className="absolute end-0 -translate-y-1/2" style={{ top }}>
          {/* same format as the hour labels */}
          <NowTime time={now.format(isUSCitizen() ? 'h:mm A' : 'H:mm')} />
        </div>
      </div>
      {/* a piece per day, so nothing shows through the gaps of the sticky header */}
      {days.map((day, index) => (
        <div
          key={day.format('YYYY-MM-DD')}
          className="absolute start-0 end-0 h-0 flex items-center z-[15] pointer-events-none"
          style={{ gridColumn: `${index + 2} / ${index + 3}`, gridRow, top }}
        >
          {index === todayIndex ? (
            <>
              <div className="w-[3px] h-[12px] rounded-full bg-newTableTextFocused" />
              <div className="flex-1 h-[3px] bg-newTableTextFocused" />
            </>
          ) : (
            <div className="flex-1 h-[1px] bg-newTableTextFocused opacity-40" />
          )}
        </div>
      ))}
    </>
  );
};

// Current time line between the slots of the day view, as tall as the slot's bottom margin
const DayNowLine: FC<{ now: Dayjs; className?: string }> = ({
  now,
  className,
}) => (
  <div
    className={clsx(
      'flex items-center h-[20px] shrink-0 pointer-events-none',
      className,
    )}
  >
    {/* same format as the slot labels */}
    <NowTime time={now.format(isUSCitizen() ? 'hh:mm A' : 'LT')} />
    <div className="flex-1 h-[3px] bg-newTableTextFocused" />
  </div>
);

// Shared hook for post actions (postiz calendar.tsx:174) — NetAmplify keeps
// delete (cancel) + open (platformPostUrl); the composer/statistics/debug
// actions need endpoints NetAmplify does not have (M5/M7).
const usePostActions = (onMutate?: () => void) => {
  const { reloadCalendarView, showError } = useCalendar();

  const mutate = useCallback(() => {
    reloadCalendarView();
    onMutate?.();
  }, [reloadCalendarView, onMutate]);

  const deletePost = useCallback(
    (post: CalendarPost) => async () => {
      // postiz: deleteDialog() promise modal; NetAmplify: window.confirm
      if (!window.confirm('Are you sure you want to delete this post?')) {
        return;
      }
      const token = getTokenCookie();
      if (!token) return;
      try {
        await api.publish.cancel(token, post.id);
        mutate();
      } catch (err) {
        showError(
          err instanceof Error ? err.message : 'Failed to delete the post',
        );
      }
    },
    [mutate, showError],
  );

  const openPost = useCallback(
    (post: CalendarPost) => () => {
      // postiz resolves /posts/:id/release-url; NetAmplify carries the live
      // link on the targets themselves
      const url = post.targets.find((t) => t.platformPostUrl)?.platformPostUrl;
      if (url) {
        window.open(url, '_blank', 'noopener');
      } else {
        showError('This post has no public link yet');
      }
    },
    [showError],
  );

  return { deletePost, openPost };
};

// A day view slot is a minute of the user's day, on the day in view (postiz)
const slotDate = (startDate: string, time: number) =>
  newDayjs(startDate)
    .hour(Math.floor(time / 60))
    .minute(time % 60);

// One day view slot's posts. Memoized, so the now line's minute tick doesn't
// re-render the slots. (postiz DaySlotColumn — NetAmplify's slot renders with
// the shared context because connections carry no per-channel posting times.)
interface DaySlotOption {
  post: CalendarPost;
  time: number;
}
const DaySlotColumn: FC<{
  option: DaySlotOption[];
  startDate: string;
}> = memo(({ option, startDate }) => (
  <CalendarColumn getDate={slotDate(startDate, option[0].time)} />
));

export const DayView = () => {
  const { integrations, posts, postDates, startDate } = useCalendar();

  const options = useMemo(() => {
    const day = newDayjs(startDate);
    // a recurring post comes with all its occurrences, only this day's make slots
    // (postiz) — NetAmplify posts are single occurrences
    const createdPosts: DaySlotOption[] = posts
      .filter(
        (post) =>
          postDates.has(post) &&
          postDates.get(post)!.format('YYYY-MM-DD') === day.format('YYYY-MM-DD'),
      )
      .map((post) => {
        const date = postDates.get(post)!;
        return { post, time: date.hour() * 60 + date.minute() };
      });
    // postiz also merges each channel's posting times here (converted from
    // UTC); NetAmplify connections carry none, so only real posts make slots.
    return sortBy(
      Object.values(groupBy(createdPosts, (p) => p.time)),
      (group) => group[0].time,
    );
  }, [integrations, posts, postDates, startDate]);

  // the now line goes right before the first upcoming slot, only on today
  const now = useNow();
  const nowIndex = useMemo(() => {
    if (!options.length || !newDayjs(startDate).isSame(now, 'day')) {
      return -1;
    }
    const upcoming = options.findIndex((option) =>
      slotDate(startDate, option[0].time).isAfter(now),
    );
    return upcoming === -1 ? options.length : upcoming;
  }, [options, startDate, now]);

  return (
    <div className="flex flex-col gap-[10px] flex-1 relative">
      <div className="absolute start-0 top-0 w-full h-full flex flex-col overflow-auto scrollbar scrollbar-thumb-fifth scrollbar-track-newBgColor">
        {options.map((option, index) => (
          <Fragment key={option[0].time}>
            {/* sits in the 20px gap under the previous slot */}
            {index === nowIndex && (
              <DayNowLine
                now={now}
                className={clsx(index > 0 && '-mt-[20px]')}
              />
            )}
            <div className="text-center text-[14px] min-h-[21px] shrink-0">
              {slotDate(startDate, option[0].time).format(
                isUSCitizen() ? 'hh:mm A' : 'LT',
              )}
            </div>
            <div
              key={option[0].time}
              className="min-h-[60px] shrink-0 rounded-[10px] flex justify-center items-center gap-[10px] mb-[20px]"
            >
              <DaySlotColumn option={option} startDate={startDate} />
            </div>
          </Fragment>
        ))}
        {nowIndex === options.length && (
          <DayNowLine now={now} className="-mt-[20px]" />
        )}
      </div>
    </div>
  );
};

export const WeekView = () => {
  const { startDate } = useCalendar();

  // Use dayjs to get localized day names (postiz — locale is default 'en')
  const localizedDays = useMemo(() => {
    const days = [];
    const weekStart = newDayjs(startDate);
    for (let i = 0; i < 7; i++) {
      const day = weekStart.add(i, 'day');
      days.push({
        name: day.format('dddd'),
        day: day.format('L'),
        date: day,
      });
    }
    return days;
  }, [startDate]);

  return (
    <div className="flex flex-col text-textColor flex-1">
      <div className="flex-1 relative">
        <div className="grid [grid-template-columns:136px_repeat(7,_minmax(0,_1fr))] tablet:[grid-template-columns:72px_repeat(7,_minmax(100px,_1fr))] gap-[4px] rounded-[10px] absolute h-full start-0 top-0 w-full overflow-auto scrollbar scrollbar-thumb-fifth scrollbar-track-newBgColor">
          <div className="z-10 bg-newTableHeader flex justify-center items-center flex-col h-[62px] rounded-[8px] sticky top-0"></div>
          {localizedDays.map((day) => (
            <div
              key={day.name}
              className="p-2 text-center bg-newTableHeader flex justify-center items-center flex-col h-[62px] rounded-[8px] sticky top-0 z-[20]"
            >
              <div className="text-[14px] font-[500] text-newTableText">
                {day.name}
              </div>
              <div
                className={clsx(
                  'text-[14px] font-[600] flex items-center justify-center gap-[6px]',
                  day.day === newDayjs().format('L') &&
                    'text-newTableTextFocused',
                )}
              >
                {day.day === newDayjs().format('L') && (
                  <div className="w-[6px] h-[6px] bg-newTableTextFocused rounded-full" />
                )}
                {day.day}
              </div>
            </div>
          ))}
          {hours.map((hour) => (
            <Fragment key={hour}>
              <div className="p-2 pe-4 tablet:px-[4px] text-center items-center justify-center flex text-[14px] tablet:text-[12px] tablet:whitespace-nowrap text-newTableText">
                {convertTimeFormatBasedOnLocality(hour)}
              </div>
              {localizedDays.map((day) => (
                <Fragment
                  key={`${startDate}-${day.date.format('YYYY-MM-DD')}-${hour}`}
                >
                  <div className="relative">
                    <CalendarColumn
                      getDate={day.date.hour(hour).startOf('hour')}
                    />
                  </div>
                </Fragment>
              ))}
            </Fragment>
          ))}
          <WeekNowLine days={localizedDays.map((day) => day.date)} />
        </div>
      </div>
    </div>
  );
};

export const MonthView = () => {
  const { startDate } = useCalendar();

  // Use dayjs to get localized day names (postiz)
  const localizedDays = useMemo(() => {
    const days = [];
    // Starting from Monday (1) to Sunday (7)
    for (let i = 1; i <= 7; i++) {
      days.push({
        name: newDayjs().day(i).format('dddd'),
        short: newDayjs().day(i).format('ddd'),
      });
    }
    return days;
  }, []);

  const calendarDays = useMemo(() => {
    const monthStart = newDayjs(startDate);
    const currentMonth = monthStart.month();

    const startOfMonth = monthStart.startOf('month');

    // Calculate the day offset for Monday (isoWeekday() returns 1 for Monday)
    const startDayOfWeek = startOfMonth.isoWeekday(); // 1 for Monday, 7 for Sunday
    const daysBeforeMonth = startDayOfWeek - 1; // Days to show from the previous month

    // Get the start date (Monday of the first week that includes this month)
    const calendarStartDate = startOfMonth.subtract(daysBeforeMonth, 'day');

    // Create an array to hold the calendar days (6 weeks * 7 days = 42 days max)
    const calendarDays = [];
    let currentDay = calendarStartDate;
    for (let i = 0; i < 42; i++) {
      let label = 'current-month';
      if (currentDay.month() < currentMonth) label = 'previous-month';
      if (currentDay.month() > currentMonth) label = 'next-month';
      calendarDays.push({
        day: currentDay,
        label,
      });

      // Move to the next day
      currentDay = currentDay.add(1, 'day');
    }
    return calendarDays;
  }, [startDate]);

  return (
    <div className="flex flex-col text-textColor flex-1">
      <div className="flex-1 flex relative">
        {/* on phones the whole month fits the width, posts show as channel avatars */}
        <div className="grid grid-cols-7 tablet:[grid-template-columns:repeat(7,_minmax(100px,_1fr))] mobile:!grid-cols-7 grid-rows-[62px_auto] mobile:grid-rows-[36px_auto] gap-[4px] mobile:gap-[2px] rounded-[10px] absolute start-0 top-0 overflow-auto w-full h-full scrollbar scrollbar-thumb-tableBorder scrollbar-track-secondary">
          {localizedDays.map((day) => (
            <div
              key={day.name}
              className="z-[20] p-2 mobile:p-0 bg-newTableHeader flex justify-center items-center flex-col h-[62px] mobile:h-[36px] rounded-[8px] sticky top-0"
            >
              <div className="mobile:hidden">{day.name}</div>
              <div className="hidden mobile:block text-[13px]">{day.short}</div>
            </div>
          ))}
          {calendarDays.map((date, index) => (
            <div
              key={index}
              className="text-center items-center justify-center flex mobile:min-w-0"
            >
              <CalendarColumn
                getDate={newDayjs(date.day).endOf('day')}
                randomHour={true}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// Loading skeleton rows — postiz showed a "Loading..." text; the milestone's
// quality gates require skeletons in the same visual language.
const LoadingRows: FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="flex flex-col gap-[10px] p-[10px]">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="h-[54px] rounded-[10px] bg-newSettings animate-pulse"
      />
    ))}
  </div>
);

export const ListView = () => {
  const { loading, listPosts, listState } = useCalendar();
  const emptyMessage =
    listState === 'scheduled'
      ? 'No upcoming posts scheduled'
      : listState === 'published'
      ? 'No published posts'
      : 'No posts';

  // Use shared post actions hook
  const { deletePost, openPost } = usePostActions();

  // Group posts by date (postiz — publishDate → scheduledAt ?? createdAt)
  const groupedPosts = useMemo(() => {
    const groups: { [key: string]: CalendarPost[] } = {};
    listPosts.forEach((post) => {
      const dateKey = postDate(post).format('YYYY-MM-DD');
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(post);
    });
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [listPosts]);

  if (loading) {
    return (
      <div className="flex flex-col flex-1 items-center justify-center">
        <LoadingRows rows={6} />
      </div>
    );
  }

  if (listPosts.length === 0) {
    return (
      <div className="flex flex-col flex-1 items-center justify-center">
        <div className="text-textColor text-[16px]">{emptyMessage}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[10px] flex-1 relative">
      <div className="absolute start-0 top-0 w-full h-full flex flex-col overflow-auto scrollbar scrollbar-thumb-fifth scrollbar-track-newBgColor">
        {groupedPosts.map(([dateKey, datePosts]) => (
          <Fragment key={dateKey}>
            <div className="text-center text-[14px] min-h-[21px] text-textColor font-[500] mt-[10px]">
              {newDayjs(dateKey).format(
                isUSCitizen() ? 'dddd, MMMM D, YYYY' : 'dddd, D MMMM YYYY',
              )}
            </div>
            <div className="flex flex-col gap-[10px] mb-[20px] px-[10px]">
              {datePosts.map((post) => (
                <PostRow
                  key={post.id}
                  post={post}
                  meta={
                    postState(post) === 'QUEUED' && isUpcoming(post)
                      ? `in ${postDate(post).fromNow(true)}`
                      : undefined
                  }
                  trailing={
                    <div className="flex items-center gap-[8px] text-textItemBlur">
                      {post.targets.some((t) => t.platformPostUrl) && (
                        <button
                          type="button"
                          title="Open post"
                          onClick={openPost(post)}
                          className="hover:text-newTextColor cursor-pointer"
                        >
                          <OpenPost />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Delete post"
                        onClick={deletePost(post)}
                        className="hover:text-red-400 cursor-pointer"
                      >
                        <DeletePost />
                      </button>
                    </div>
                  }
                />
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
};

export const Calendar = () => {
  const { display } = useCalendar();
  return (
    <>
      {display === 'list' ? (
        <ListView />
      ) : display === 'day' ? (
        <DayView />
      ) : display === 'week' ? (
        <WeekView />
      ) : (
        <MonthView />
      )}
    </>
  );
};

export const CalendarColumn: FC<{
  getDate: Dayjs;
  randomHour?: boolean;
}> = memo((props) => {
  const { getDate, randomHour } = props;
  const router = useRouter();
  const {
    integrations,
    posts,
    postDates,
    changeDate,
    display,
    reloadCalendarView,
    loading,
    currentHour,
    showError,
    openComposer,
  } = useCalendar();

  const postList = useMemo(() => {
    if (display === 'week') {
      const start = getDate.startOf('hour').valueOf();
      const end = getDate.endOf('hour').valueOf();
      return posts.filter((post) => {
        if (!postDates.has(post)) return false;
        const time = postDates.get(post)!.valueOf();
        return time >= start && time < end;
      });
    }
    const format = display === 'day' ? 'YYYY-MM-DD HH:mm' : 'DD/MM/YYYY';
    const cell = getDate.format(format);
    return posts.filter(
      (post) =>
        postDates.has(post) && postDates.get(post)!.format(format) === cell,
    );
  }, [posts, postDates, display, getDate]);

  const [showAll, setShowAll] = useState(false);
  const showAllFunc = useCallback(() => {
    setShowAll(true);
  }, []);
  const showLessFunc = useCallback(() => {
    setShowAll(false);
  }, []);
  const list = useMemo(() => {
    if (showAll) {
      return postList;
    }
    return postList.slice(0, 3);
  }, [postList, showAll]);

  // currentHour comes from one shared clock, so passed hours get blocked
  // while the calendar stays open
  const isBeforeNow = useMemo(
    () => getDate.startOf('hour').isBefore(currentHour),
    [getDate, currentHour],
  );

  const [{ canDrop }, drop] = useDrop(
    () => ({
      accept: 'post',
      drop: async (item: { id: string }) => {
        if (isBeforeNow) return;

        const token = getTokenCookie();
        if (!token) return;

        // postiz asks "what do you want to do" for already published posts
        // (republish); NetAmplify's backend only reschedules QUEUED targets,
        // so those drops are refused with the inline error instead.
        const post = posts.find((p) => p.id === item.id);
        if (
          !post ||
          !post.targets.some(
            (t) => t.status === 'QUEUED' || t.status === 'PUBLISHING',
          )
        ) {
          showError('Only scheduled posts can be rescheduled');
          return;
        }

        // optimistic move + PATCH + refetch; on error the refetch rolls the
        // calendar back to the server state and the error shows inline
        changeDate(item.id, getDate);
        try {
          await api.publish.reschedule(token, item.id, getDate.toISOString());
          reloadCalendarView();
        } catch (err) {
          reloadCalendarView();
          showError(
            err instanceof Error ? err.message : 'Reschedule failed',
          );
        }
      },
      collect: (monitor) => ({
        canDrop: isBeforeNow
          ? false
          : !!monitor.canDrop() && !!monitor.isOver(),
      }),
    }),
    [posts, isBeforeNow, getDate, changeDate, reloadCalendarView, showError],
  );

  // postiz opens the add/edit composer here (or the connect-providers modal
  // when no channel is connected) — the M5 composer takes the slot's date
  const addModal = useCallback(() => {
    if (!integrations.length) {
      router.push('/connections');
      return;
    }
    openComposer(getDate);
  }, [integrations, router, openComposer, getDate]);

  const { deletePost, openPost } = usePostActions();

  return (
    <div
      className={clsx(
        // M12: every day cell gets a visible border (past + future) so the
        // calendar reads as a grid of distinct boxes against the animated bg.
        'flex flex-col w-full min-h-full relative border border-nxCalBorder rounded-[8px]',
        isBeforeNow && 'repeated-strip',
        loading && 'animate-pulse',
        isBeforeNow && 'cursor-not-allowed',
      )}
      ref={drop as unknown as React.Ref<HTMLDivElement>}
    >
      {display === 'month' && (
        <div
          className={clsx(
            'pt-[3px] text-[14px] mobile:pt-[2px] mobile:text-[12px] flex justify-center',
          )}
        >
          {/* every day number gets the same box so only today's is filled */}
          <div
            className={clsx(
              'h-[24px] min-w-[24px] px-[5px] mobile:h-[20px] mobile:min-w-[20px] mobile:px-[4px] rounded-[6px] flex items-center justify-center',
              getDate.isSame(currentHour, 'day') &&
                'bg-newTableTextFocused text-black font-[600]',
            )}
          >
            {getDate.date()}
          </div>
        </div>
      )}
      <div
        className={clsx(
          'relative flex flex-col flex-1 text-white rounded-[8px] min-h-[70px]',
          display === 'month' && 'mobile:min-h-[44px]',
          canDrop && 'border border-[#612BD3]',
        )}
      >
        <div
          className={clsx(
            'flex-col text-[12px] pointer w-full flex scrollbar scrollbar-thumb-tableBorder scrollbar-track-secondary',
            isBeforeNow ? 'flex-1' : 'cursor-pointer',
            isBeforeNow && postList.length === 0 && 'col-calendar',
            // the "Date passed" hint is wider than a phone month cell
            display === 'month' && 'mobile:before:hidden',
          )}
        >
          {loading && (
            <div className="h-full w-full p-[5px] animate-pulse absolute left-0 top-0 z-[50]">
              <div className="h-full w-full bg-newSettings rounded-[10px]" />
            </div>
          )}
          {list.map((post) => (
            <div
              key={post.id}
              className={clsx(
                'text-textColor p-[2.5px] relative flex flex-col justify-center items-center',
              )}
            >
              <div
                className={clsx(
                  'relative w-full flex flex-col items-center p-[2.5px]',
                  display === 'month' && 'mobile:p-0',
                )}
              >
                <CalendarItem
                  display={display as 'day' | 'week' | 'month'}
                  isBeforeNow={isBeforeNow}
                  date={getDate}
                  state={postState(post)}
                  openPost={openPost(post)}
                  post={post}
                  deletePost={deletePost(post)}
                />
              </div>
            </div>
          ))}
          {!showAll && postList.length > 3 && (
            <div
              className="text-center hover:underline py-[5px] text-textColor"
              onClick={showAllFunc}
            >
              <span className={clsx(display === 'month' && 'mobile:hidden')}>
                + Show more ({postList.length - 3})
              </span>
              {display === 'month' && (
                <span className="hidden mobile:inline">
                  +{postList.length - 3}
                </span>
              )}
            </div>
          )}
          {showAll && postList.length > 3 && (
            <div
              className="text-center hover:underline py-[5px]"
              onClick={showLessFunc}
            >
              <span className={clsx(display === 'month' && 'mobile:hidden')}>
                - Show less
              </span>
              {display === 'month' && (
                <ChevronUpIcon
                  size={16}
                  className="hidden mobile:inline"
                />
              )}
            </div>
          )}
        </div>
        {!isBeforeNow && (
          <div
            className="pb-[2.5px] px-[5px] flex-1 flex"
            onClick={addModal}
            title={
              integrations.length
                ? 'Create a post'
                : 'Connect a platform to start posting'
            }
          >
            <div
              className={clsx(
                display === 'month'
                  ? 'flex-1 min-h-[40px] w-full'
                  : !postList.length
                  ? 'min-h-full w-full p-[5px]'
                  : 'min-h-[40px] w-full',
                'flex items-center justify-center cursor-pointer pb-[2.5px]',
              )}
            >
              {display !== 'day' && (
                <div
                  className={clsx(
                    'group hover:before:h-[30px] w-full h-full rounded-[10px] flex justify-center items-center text-white',
                  )}
                >
                  {/* z-[16]: above the now line (z-[15]), under the sticky day headers (z-[20]) */}
                  <div
                    className={`group-hover:before:content-["+"] pb-[5px] flex justify-center items-center rounded-[8px] transition-all group-hover:bg-btnPrimary w-full h-full max-w-[40px] max-h-[40px] relative z-[16]`}
                  />
                </div>
              )}
              {display === 'day' && (
                <div
                  className={`group/day w-full h-full rounded-[10px] py-[10px] flex-wrap hover:border hover:border-seventh flex justify-center items-center gap-[20px] mobile:gap-[12px]`}
                >
                  {/* the channels are faded until the slot is hovered, a brand
                      mark can't be: it only shows with the hover (see isBrandMark) */}
                  {integrations.map((selectedIntegration) => (
                    <div
                      className={clsx(
                        'relative',
                        !isBrandMark(selectedIntegration.identifier) &&
                          'opacity-30 grayscale group-hover/day:grayscale-0 group-hover/day:opacity-100',
                      )}
                      key={selectedIntegration.id}
                    >
                      <div
                        className={clsx(
                          'relative w-[34px] h-[34px] rounded-[8px] flex justify-center items-center filter transition-all duration-500',
                        )}
                      >
                        {/* postiz renders the channel's avatar picture +
                            platform mark; NetAmplify connections have no
                            avatar, so the platform mark stands alone */}
                        <PlatformIcon
                          identifier={selectedIntegration.identifier}
                          size={32}
                          className={clsx(
                            'rounded-[8px]',
                            isBrandMark(selectedIntegration.identifier) &&
                              'opacity-30 grayscale group-hover/day:grayscale-0 group-hover/day:opacity-100',
                          )}
                          iconClassName="rounded-[8px] border border-fifth"
                          markClassName="bg-newBgColorInner hidden group-hover/day:flex"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

const CalendarItem: FC<{
  date: Dayjs;
  isBeforeNow: boolean;
  deletePost: () => void;
  openPost: () => void;
  state: PostViewState;
  display: 'day' | 'week' | 'month';
  showTime?: boolean;
  post: CalendarPost;
}> = memo((props) => {
  const {
    post,
    date,
    isBeforeNow,
    state,
    display,
    deletePost,
    showTime,
    openPost,
  } = props;

  const { openPost: openDrawer } = usePostDrawer();

  const [{ opacity }, dragRef] = useDrag(
    () => ({
      type: 'post',
      item: {
        id: post.id,
        date,
      },
      collect: (monitor) => ({
        opacity: monitor.isDragging() ? 0 : 1,
      }),
    }),
    [post.id, date],
  );

  // the first target with an error is this post's error (postiz: post.error)
  const firstError = post.targets.find((t) => t.error)?.error;
  const hasLiveUrl = post.targets.some((t) => t.platformPostUrl);
  const title = postTitle(post) || 'no content';
  const time = postDate(post).format(isUSCitizen() ? 'hh:mm A' : 'HH:mm');
  const failedCount = post.targets.filter((t) => t.status === 'FAILED').length;
  const statusLabel =
    state === 'PUBLISHED'
      ? 'Published'
      : state === 'ERROR'
        ? failedCount > 0
          ? `Failed · ${failedCount}`
          : 'Failed'
        : 'Scheduled';

  return (
    <div
      ref={dragRef as unknown as React.Ref<HTMLDivElement>}
      onClick={() => openDrawer(post.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDrawer(post.id);
        }
      }}
      role="button"
      tabIndex={0}
      title={`Open "${title}"`}
      style={{
        opacity,
      }}
      className={clsx(
        'group relative mx-auto flex w-full cursor-pointer flex-col rounded-[10px] border transition-all duration-150',
        display !== 'month' && 'max-w-[460px]',
        state === 'ERROR' && 'border-red-500/50 bg-red-500/5 hover:border-red-500',
        state === 'PUBLISHED' &&
          'border-green-500/40 bg-green-500/5 hover:border-green-500',
        state === 'QUEUED' &&
          'border-newTableBorder bg-newColColor hover:border-btnPrimary/60',
        'hover:shadow-[0_6px_20px_rgba(0,0,0,0.28)] hover:-translate-y-[1px]',
        isBeforeNow && '!opacity-70 !grayscale',
        display === 'month' && 'mobile:rounded-[8px] mobile:p-[4px]',
      )}
    >
      {/* status is shown as a text chip in the header below */}
      <div
        className={clsx(
          'flex items-center justify-between gap-[6px] px-[10px] pt-[7px]',
          display === 'month' && 'mobile:hidden',
        )}
      >
        <span className="shrink-0 text-[11px] font-[600] text-textItemBlur">
          {time}
        </span>
        <span
          className={clsx(
            'rounded-[5px] px-[6px] py-[1px] text-[10px] font-[600] uppercase tracking-[0.3px]',
            state === 'PUBLISHED' && 'bg-green-500/15 text-green-400',
            state === 'ERROR' && 'bg-red-500/15 text-red-400',
            state === 'QUEUED' && 'bg-newBgColorInner text-newTableTextFocused',
          )}
        >
          {statusLabel}
        </span>
        <div className="flex flex-1 items-center justify-end gap-[8px]">
          {hasLiveUrl && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openPost();
              }}
              aria-label="Open the live post"
              title="Open the live post"
              className="hidden text-textItemBlur transition hover:text-btnPrimary group-hover:block"
            >
              <OpenPost />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deletePost();
            }}
            aria-label="Delete post"
            title="Delete"
            className="hidden text-textItemBlur transition hover:text-red-400 group-hover:block"
          >
            <DeletePost />
          </button>
        </div>
      </div>
      <div
        className={clsx(
          'px-[10px] pt-[3px] text-[12px] font-[500] leading-[1.35] text-newTextColor',
          display === 'month' ? 'line-clamp-1 mobile:hidden' : 'line-clamp-2',
        )}
      >
        {title}
      </div>
      <div
        className={clsx(
          'flex items-center gap-[3px] px-[10px] pb-[8px] pt-[5px]',
          display === 'month' &&
            'mobile:flex-col mobile:items-center mobile:gap-[2px] mobile:pt-[2px]',
        )}
      >
        {post.targets.slice(0, 4).map((target, index) => (
          <PlatformIcon
            key={target.id}
            identifier={platformIcon(target.platform)}
            size={14}
            inactive={isBeforeNow}
            className="relative"
            iconClassName={clsx(
              'w-[14px] h-[14px] rounded-[3px] border border-fifth',
              display === 'month' && index > 0 && 'mobile:hidden',
            )}
          />
        ))}
        {post.targets.length > 4 && (
          <span
            className={clsx(
              'ml-[2px] rounded-[5px] bg-newBgColorInner px-[5px] py-[1px] text-[9px] font-[600] text-textItemBlur',
              display === 'month' && 'mobile:hidden',
            )}
          >
            +{post.targets.length - 4}
          </span>
        )}
        {showTime && (
          <span className="ml-auto text-[10px] text-textItemBlur">{time}</span>
        )}
      </div>
      {state === 'ERROR' && firstError && (
        <div className="pointer-events-none absolute inset-x-[10px] -bottom-[4px] z-30 hidden rounded-[6px] bg-black/90 px-[8px] py-[4px] text-[10px] leading-[1.3] text-red-300 group-hover:block">
          {firstError.slice(0, 100)}
        </div>
      )}
    </div>
  );
});

// OpenPost / DeletePost — postiz calendar.tsx:1584 / 1623, copied verbatim
// (the Statistics/CopyDebug/Duplicate/Preview icons belong to postiz-only
// features and are not ported).
const OpenPost = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
  >
    <path
      d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8ZM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96ZM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26Zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.08 16Zm2.95-8H5.08a7.99 7.99 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.03 8ZM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96ZM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2Zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56ZM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38Z"
      fill="currentColor"
    />
  </svg>
);

const DeletePost = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M15 10V18H9V10H15ZM14 4H9.9L8.9 5H6V7H18V5H15L14 4ZM17 8H7V18C7 19.1 7.9 20 9 20H15C16.1 20 17 19.1 17 18V8Z"
      fill="currentColor"
    />
  </svg>
);

// ---------------------------------------------------------------------------
// Filters — the calendar header (ported from postiz filters.tsx)
// ---------------------------------------------------------------------------

export const Filters = () => {
  const calendar = useCalendar();

  // Calculate display date range text, short is the phone version (postiz)
  const getDisplayText = (short?: boolean) => {
    const startDate = newDayjs(calendar.startDate);
    const endDate = newDayjs(calendar.endDate);

    switch (calendar.display) {
      case 'day':
        return startDate.format(short ? 'ddd (L)' : 'dddd (L)');
      case 'week':
        return `${startDate.format('L')} - ${endDate.format('L')}`;
      case 'month':
        return startDate.format('MMMM YYYY');
      default:
        return '';
    }
  };

  const setToday = useCallback(() => {
    const currentRange = getDateRange(
      calendar.display as 'day' | 'week' | 'month',
    );

    // Check if we're already showing today's range
    if (
      calendar.startDate === currentRange.startDate &&
      calendar.endDate === currentRange.endDate
    ) {
      return; // No need to set the same range
    }

    calendar.setFilters({
      startDate: currentRange.startDate,
      endDate: currentRange.endDate,
      display: calendar.display as 'day' | 'week' | 'month',
    });
  }, [calendar]);

  const setDay = useCallback(() => {
    // If already in day view and showing today, don't change
    if (calendar.display === 'day') {
      const todayRange = getDateRange('day');
      if (calendar.startDate === todayRange.startDate) {
        return;
      }
    }

    const range = getDateRange('day');
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: 'day',
    });
  }, [calendar]);

  const setWeek = useCallback(() => {
    // If already in week view and showing current week, don't change
    if (calendar.display === 'week') {
      const currentWeekRange = getDateRange('week');
      if (calendar.startDate === currentWeekRange.startDate) {
        return;
      }
    }

    const range = getDateRange('week');
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: 'week',
    });
  }, [calendar]);

  const setMonth = useCallback(() => {
    // If already in month view and showing current month, don't change
    if (calendar.display === 'month') {
      const currentMonthRange = getDateRange('month');
      if (calendar.startDate === currentMonthRange.startDate) {
        return;
      }
    }

    const range = getDateRange('month');
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: 'month',
    });
  }, [calendar]);

  const setList = useCallback(() => {
    if (calendar.display === 'list') {
      return;
    }

    const range = getDateRange('list');
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: 'list',
    });
  }, [calendar]);

  const setCalendarView = useCallback(() => {
    if (calendar.display !== 'list') {
      return;
    }

    const range = getDateRange('week');
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: 'week',
    });
  }, [calendar]);

  const next = useCallback(() => {
    const currentStart = newDayjs(calendar.startDate);
    let nextStart: Dayjs;

    switch (calendar.display) {
      case 'day':
        nextStart = currentStart.add(1, 'day');
        break;
      case 'week':
        nextStart = currentStart.add(1, 'week');
        break;
      case 'month':
        nextStart = currentStart.add(1, 'month');
        break;
      default:
        nextStart = currentStart.add(1, 'week');
    }

    const range = getDateRange(
      calendar.display as 'day' | 'week' | 'month',
      nextStart.format('YYYY-MM-DD'),
    );
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: calendar.display as 'day' | 'week' | 'month',
    });
  }, [calendar]);

  const previous = useCallback(() => {
    const currentStart = newDayjs(calendar.startDate);
    let prevStart: Dayjs;

    switch (calendar.display) {
      case 'day':
        prevStart = currentStart.subtract(1, 'day');
        break;
      case 'week':
        prevStart = currentStart.subtract(1, 'week');
        break;
      case 'month':
        prevStart = currentStart.subtract(1, 'month');
        break;
      default:
        prevStart = currentStart.subtract(1, 'week');
    }

    const range = getDateRange(
      calendar.display as 'day' | 'week' | 'month',
      prevStart.format('YYYY-MM-DD'),
    );
    calendar.setFilters({
      startDate: range.startDate,
      endDate: range.endDate,
      display: calendar.display as 'day' | 'week' | 'month',
    });
  }, [calendar]);

  const isListView = calendar.display === 'list';

  const setListStateFilter = useCallback(
    (next: ListStateFilter) => () => {
      if (calendar.listState === next) return;
      calendar.setListState(next);
    },
    [calendar],
  );

  // postiz: all/scheduled/draft/published — 'draft' dropped (no drafts in
  // NetAmplify)
  const listStateOptions: { value: ListStateFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'scheduled', label: 'Scheduled' },
    { value: 'published', label: 'Published' },
  ];

  const previousPage = useCallback(() => {
    if (calendar.listPage > 0) {
      calendar.setListPage(calendar.listPage - 1);
    }
  }, [calendar]);

  const nextPage = useCallback(() => {
    if (calendar.listPage < calendar.listTotalPages - 1) {
      calendar.setListPage(calendar.listPage + 1);
    }
  }, [calendar]);

  return (
    <div className="text-textColor flex flex-row flex-wrap gap-[8px] items-center select-none">
      {/* phones: view switcher first, then the date or list row */}
      {!isListView && (
        <div className="flex flex-grow flex-row items-center gap-[10px] mobile:order-3 mobile:basis-full mobile:min-w-0 mobile:gap-[8px]">
          <div className="border h-[42px] border-newTableBorder bg-newTableBorder gap-[1px] flex items-center rounded-[8px] overflow-hidden mobile:flex-1 mobile:min-w-0">
            <div
              onClick={previous}
              className="cursor-pointer text-textColor rtl:rotate-180 px-[9px] mobile:px-0 mobile:w-[36px] bg-newBgColorInner h-full flex items-center justify-center hover:text-textItemFocused hover:bg-boxFocused"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="8"
                height="12"
                viewBox="0 0 8 12"
                fill="none"
              >
                <path
                  d="M6.5 11L1.5 6L6.5 1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="min-w-[200px] mobile:min-w-0 mobile:flex-1 text-center bg-newBgColorInner h-full flex items-center justify-center">
              <div className="py-[3px] px-[9px] mobile:px-[4px] rounded-[5px] transition-all text-[14px] mobile:truncate">
                <span className="mobile:hidden">{getDisplayText()}</span>
                <span className="hidden mobile:inline">
                  {getDisplayText(true)}
                </span>
              </div>
            </div>
            <div
              onClick={next}
              className="cursor-pointer text-textColor rtl:rotate-180 px-[9px] mobile:px-0 mobile:w-[36px] bg-newBgColorInner h-full flex items-center justify-center hover:text-textItemFocused hover:bg-boxFocused"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="8"
                height="12"
                viewBox="0 0 8 12"
                fill="none"
              >
                <path
                  d="M1.5 11L6.5 6L1.5 1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
          <div className="flex-1 mobile:flex-none text-[14px] font-[500]">
            <div className="text-center flex h-[42px]">
              <div
                onClick={setToday}
                className="hover:text-textItemFocused hover:bg-boxFocused py-[3px] px-[9px] flex justify-center items-center rounded-[8px] transition-all cursor-pointer text-[14px] bg-newBgColorInner border border-newTableBorder"
              >
                Today
              </div>
            </div>
          </div>
        </div>
      )}
      {isListView && (
        <div className="flex flex-grow flex-row items-center gap-[10px] mobile:flex-wrap mobile:order-3 mobile:basis-full mobile:min-w-0 mobile:gap-[8px]">
          <div
            className={clsx(
              'border h-[42px] border-newTableBorder bg-newTableBorder gap-[1px] flex items-center rounded-[8px] overflow-hidden mobile:order-2 mobile:w-full',
              calendar.listTotalPages <= 1 && 'mobile:hidden',
            )}
          >
            <div
              onClick={previousPage}
              className={clsx(
                'text-textColor rtl:rotate-180 px-[9px] mobile:px-0 mobile:w-[36px] bg-newBgColorInner h-full flex items-center justify-center',
                calendar.listPage > 0
                  ? 'cursor-pointer hover:text-textItemFocused hover:bg-boxFocused'
                  : 'opacity-50 cursor-not-allowed',
              )}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="8"
                height="12"
                viewBox="0 0 8 12"
                fill="none"
              >
                <path
                  d="M6.5 11L1.5 6L6.5 1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="min-w-[200px] mobile:min-w-0 mobile:flex-1 text-center bg-newBgColorInner h-full flex items-center justify-center">
              <div className="py-[3px] px-[9px] rounded-[5px] transition-all text-[14px]">
                Page {calendar.listPage + 1} of{' '}
                {Math.max(1, calendar.listTotalPages)}
              </div>
            </div>
            <div
              onClick={nextPage}
              className={clsx(
                'text-textColor rtl:rotate-180 px-[9px] mobile:px-0 mobile:w-[36px] bg-newBgColorInner h-full flex items-center justify-center',
                calendar.listPage < calendar.listTotalPages - 1
                  ? 'cursor-pointer hover:text-textItemFocused hover:bg-boxFocused'
                  : 'opacity-50 cursor-not-allowed',
              )}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="8"
                height="12"
                viewBox="0 0 8 12"
                fill="none"
              >
                <path
                  d="M1.5 11L6.5 6L1.5 1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
          <div className="flex flex-row p-[4px] border border-newTableBorder rounded-[8px] text-[14px] font-[500] mobile:order-1 mobile:w-full mobile:overflow-x-auto">
            {listStateOptions.map((option) => (
              <div
                key={option.value}
                onClick={setListStateFilter(option.value)}
                className={clsx(
                  'pt-[6px] pb-[5px] cursor-pointer min-w-[80px] px-[12px] text-center rounded-[6px] mobile:flex-1 mobile:min-w-fit mobile:px-[8px] mobile:whitespace-nowrap',
                  calendar.listState === option.value &&
                    'text-textItemFocused bg-boxFocused',
                )}
              >
                {option.label}
              </div>
            ))}
          </div>
          <div className="flex-1 mobile:hidden" />
        </div>
      )}
      <div
        className={clsx(
          'flex flex-row p-[4px] border border-newTableBorder rounded-[8px] text-[14px] font-[500] mobile:order-1 mobile:flex-1 mobile:overflow-x-auto',
          isListView && 'hidden mobile:flex',
        )}
      >
        <div
          className={clsx(
            'pt-[6px] pb-[5px] cursor-pointer w-[74px] mobile:w-auto mobile:flex-1 mobile:min-w-fit mobile:px-[6px] mobile:whitespace-nowrap text-center rounded-[6px]',
            calendar.display === 'day' && 'text-textItemFocused bg-boxFocused',
          )}
          onClick={setDay}
        >
          Day
        </div>
        <div
          className={clsx(
            'pt-[6px] pb-[5px] cursor-pointer w-[74px] mobile:w-auto mobile:flex-1 mobile:min-w-fit mobile:px-[6px] mobile:whitespace-nowrap text-center rounded-[6px]',
            calendar.display === 'week' &&
              'text-textItemFocused bg-boxFocused',
          )}
          onClick={setWeek}
        >
          Week
        </div>
        <div
          className={clsx(
            'pt-[6px] pb-[5px] cursor-pointer w-[74px] mobile:w-auto mobile:flex-1 mobile:min-w-fit mobile:px-[6px] mobile:whitespace-nowrap text-center rounded-[6px]',
            calendar.display === 'month' &&
              'text-textItemFocused bg-boxFocused',
          )}
          onClick={setMonth}
        >
          Month
        </div>
        {/* the list toggle joins the view switcher on phones */}
        <div
          className={clsx(
            'hidden mobile:block pt-[6px] pb-[5px] cursor-pointer mobile:flex-1 mobile:min-w-fit mobile:px-[6px] mobile:whitespace-nowrap text-center rounded-[6px]',
            isListView && 'text-textItemFocused bg-boxFocused',
          )}
          onClick={setList}
        >
          List
        </div>
      </div>
      <div className="flex flex-row p-[4px] border border-newTableBorder rounded-[8px] text-[14px] font-[500] mobile:hidden">
        <div
          onClick={setCalendarView}
          className={clsx(
            'pt-[6px] pb-[5px] cursor-pointer flex justify-center items-center w-[34px] text-center rounded-[6px]',
            !isListView && 'text-textItemFocused bg-boxFocused',
          )}
        >
          {/*calendar*/}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="17"
            height="19"
            viewBox="0 0 17 19"
            fill="none"
          >
            <path
              d="M15.75 7.41667H0.75M11.5833 0.75V4.08333M4.91667 0.75V4.08333M4.75 17.4167H11.75C13.1501 17.4167 13.8502 17.4167 14.385 17.1442C14.8554 16.9045 15.2378 16.522 15.4775 16.0516C15.75 15.5169 15.75 14.8168 15.75 13.4167V6.41667C15.75 5.01654 15.75 4.31647 15.4775 3.78169C15.2378 3.31129 14.8554 2.92883 14.385 2.68915C13.8502 2.41667 13.1501 2.41667 11.75 2.41667H4.75C3.34987 2.41667 2.6498 2.41667 2.11502 2.68915C1.64462 2.92883 1.26217 3.31129 1.02248 3.78169C0.75 4.31647 0.75 5.01654 0.75 6.41667V13.4167C0.75 14.8168 0.75 15.5169 1.02248 16.0516C1.26217 16.522 1.64462 16.9045 2.11502 17.1442C2.6498 17.4167 3.34987 17.4167 4.75 17.4167Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div
          onClick={setList}
          className={clsx(
            'pt-[6px] pb-[5px] flex justify-center items-center cursor-pointer w-[34px] text-center rounded-[6px]',
            isListView && 'text-textItemFocused bg-boxFocused',
          )}
        >
          {/*list*/}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path
              d="M17.5 10L7.5 10M17.5 5.00002L7.5 5.00002M17.5 15L7.5 15M4.16667 10C4.16667 10.4603 3.79357 10.8334 3.33333 10.8334C2.8731 10.8334 2.5 10.4603 2.5 10C2.5 9.53978 2.8731 9.16669 3.33333 9.16669C3.79357 9.16669 4.16667 9.53978 4.16667 10ZM4.16667 5.00002C4.16667 5.46026 3.79357 5.83335 3.33333 5.83335C2.8731 5.83335 2.5 5.46026 2.5 5.00002C2.5 4.53978 2.8731 4.16669 3.33333 4.16669C3.79357 4.16669 4.16667 4.53978 4.16667 5.00002ZM4.16667 15C4.16667 15.4603 3.79357 15.8334 3.33333 15.8334C2.8731 15.8334 2.5 15.4603 2.5 15C2.5 14.5398 2.8731 14.1667 3.33333 14.1667C3.79357 14.1667 4.16667 14.5398 4.16667 15Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// The view (postiz launches.component.tsx page column + dnd.provider.tsx)
// ---------------------------------------------------------------------------

// without a context react-dnd keeps the manager in a global it clears from an
// effect cleanup, a remount of the calendar in the same tick then builds a
// second manager while the first still owns the window listeners and the
// backend throws "Cannot have two HTML5 backends at the same time" (postiz
// dnd.provider.tsx, CLOUD-252). The editor-path event filtering around it is
// postiz-only and dropped.
const dndContext = typeof window === 'undefined' ? undefined : window;

const CalendarPageColumn: FC = () => {
  const { error, clearError, posts, loading } = useCalendar();

  return (
    // postiz launches.component.tsx:661 — the page column (its channels
    // sidebar is dropped: NetAmplify has no per-channel posting times to
    // manage) holding Filters + the calendar, filling the shell content area.
    <div className="flex flex-1 min-h-0 flex-col gap-[10px] bg-newBgColorInner rounded-[12px] p-[10px] mobile:p-[6px] overflow-hidden">
      {error && (
        // postiz toasts errors; NetAmplify shows them inline (shell.tsx note)
        <div className="flex items-center justify-between gap-[10px] rounded-[8px] border border-red-500/30 bg-red-500/10 p-[10px] text-[13px] text-red-400">
          <span>{error}</span>
          <button
            type="button"
            onClick={clearError}
            className="cursor-pointer hover:text-red-300"
            aria-label="Dismiss error"
          >
            <CrossIcon size={14} />
          </button>
        </div>
      )}
      {/* honest empty state — postiz has none (an org always has posts);
          NetAmplify can be empty, so say so above the grid */}
      {!loading && posts.length === 0 && (
        <div className="rounded-[8px] border border-newTableBorder bg-newColColor p-[10px] text-center text-[13px] text-textItemBlur">
          No posts yet — publish a PostCard to schedule your first post.
        </div>
      )}
      <Filters />
      <div className="flex flex-1 min-h-0">
        <Calendar />
      </div>
    </div>
  );
};

export const CalendarView = () => {
  const token = getTokenCookie();
  if (!token) {
    // the (app) route-group guard owns the redirect
    return null;
  }
  return (
    <DndProvider backend={HTML5Backend} context={dndContext}>
      <CalendarProvider>
        <CalendarPageColumn />
      </CalendarProvider>
    </DndProvider>
  );
};
