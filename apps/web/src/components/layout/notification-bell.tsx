'use client';

// /home/z/my-project/netamplify-app/apps/web/src/components/layout/notification-bell.tsx
// NetAmplify Web — notification bell (M9).
//
// Ported from postiz apps/frontend/src/components/notifications/
// notification.component.tsx (badge fetch + click-away dropdown, lines 64-204)
// — adapted to NetAmplify's apiFetch client + design tokens, with the same
// behavior contract:
//   - the badge (GET /api/notifications) polls gently and zeroes locally when
//     the dropdown opens;
//   - opening the dropdown fetches GET /api/notifications/list, which marks
//     everything read server-side (postiz getNotifications semantics), so the
//     list call runs only when the popup opens (dedupingInterval: 0);
//   - "new" rows (createdAt > lastReadNotifications) carry the pink dot.

import React, { useCallback, useState, useRef, useEffect } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { api, type NotificationItem } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';

/** Bell SVG — postiz notification.component.tsx icon, verbatim. */
const BellIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
  >
    <path
      d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Relative time if <24h, else the full date (postiz row format). */
const formatRowTime = (createdAt: string): string => {
  const d = new Date(createdAt);
  const ageMs = Date.now() - d.getTime();
  if (ageMs < 24 * 3600 * 1000) {
    const mins = Math.floor(ageMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ago`;
  }
  return d.toLocaleString();
};

const NotificationRow: React.FC<{ item: NotificationItem; isNew: boolean }> = ({
  item,
  isNew,
}) => {
  const inner = (
    <div
      className={clsx(
        'flex items-start gap-[8px] px-[12px] py-[8px] text-[12px] leading-[1.45] border-b border-newTableBorder last:border-b-0',
        isNew ? 'bg-newColColor' : 'bg-transparent',
      )}
    >
      <span
        className={clsx(
          'mt-[5px] h-[7px] w-[7px] shrink-0 rounded-full',
          item.type === 'success' && 'bg-green-500',
          item.type === 'fail' && 'bg-red-500',
          (!item.type || item.type === 'info') && 'bg-[#612BD3]',
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-newTextColor break-words">{item.content}</div>
        <div className="mt-[2px] flex items-center gap-[8px] text-[11px] text-textItemBlur">
          <span>{formatRowTime(item.createdAt)}</span>
          {isNew && <span className="font-[600] text-[#D82D7E]">new</span>}
        </div>
      </div>
    </div>
  );
  if (item.link) {
    return (
      <a
        href={item.link}
        target="_blank"
        rel="noopener noreferrer"
        className="block hover:bg-newColColor"
      >
        {inner}
      </a>
    );
  }
  return inner;
};

// react-use-click-away stand-in: postiz uses useClickAway; a document
// mousedown listener covers the same close-on-outside-click contract.
export const NotificationBell: React.FC = () => {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  const token = getTokenCookie();

  // Badge — gentle poll (postiz useSWR default revalidation, refocus off).
  const { data: badge, mutate: mutateBadge } = useSWR(
    token ? ['notifications-badge', token] : null,
    async () => {
      try {
        return await api.notifications.unreadCount(token!);
      } catch {
        return { total: 0 };
      }
    },
    {
      refreshInterval: 60_000,
      revalidateOnFocus: false,
      refreshWhenHidden: false,
    },
  );

  // List — every call marks everything read, so it only runs when the popup
  // opens (postiz useNotificationsList, dedupingInterval: 0).
  const { data: list, isValidating } = useSWR(
    show && token ? ['notifications-list', token] : null,
    async () => {
      const result = await api.notifications.list(token!, 20);
      return { ...result, fetchedAt: Date.now() };
    },
    { revalidateOnFocus: false, dedupingInterval: 0 },
  );

  const toggle = useCallback(() => {
    setShow((prev) => !prev);
  }, []);

  // When the dropdown opens, zero the unread badge locally. The list call
  // (keyed on `show`) marks everything read server-side, so the next poll
  // would zero it anyway — this just gives instant UI feedback.
  //
  // This MUST run in an effect, NOT inside the `setShow` updater. Calling
  // `mutateBadge` inside the updater triggered React's "Cannot update a
  // component while rendering a different component" warning, because SWR's
  // mutate schedules a state update and React 18+ runs updaters during
  // render. Moving it here decouples it from the render phase.
  useEffect(() => {
    if (show) {
      mutateBadge({ total: 0 }, { revalidate: false });
    }
  }, [show, mutateBadge]);

  useEffect(() => {
    if (!show) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setShow(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [show]);

  const lastReadMs = (list?.fetchedAt ?? 0) - (isValidating ? 0 : 1500);
  const isNew = (createdAt: string) =>
    !isValidating && new Date(createdAt).getTime() > lastReadMs;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label="Notifications"
        title="Notifications"
        className="relative flex items-center justify-center w-[32px] h-[32px] rounded-[8px] hover:text-newTextColor hover:bg-boxFocused cursor-pointer"
      >
        <BellIcon />
        {!!badge?.total && badge.total > 0 && (
          <span className="absolute -top-[2px] -end-[2px] flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-[#D82D7E] px-[3px] text-[9px] font-[700] leading-none text-white">
            {badge.total > 9 ? '9+' : badge.total}
          </span>
        )}
      </button>
      {show && (
        <div className="absolute end-0 top-[40px] z-[500] w-[320px] mobile:w-[280px] rounded-[10px] border border-newTableBorder bg-newBgColorInner shadow-2xl overflow-hidden">
          <div className="px-[12px] py-[8px] text-[11px] font-[700] uppercase tracking-wide text-textItemBlur border-b border-newTableBorder">
            Notifications
          </div>
          <div className="max-h-[360px] overflow-y-auto scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner">
            {(list?.notifications ?? []).length === 0 ? (
              <div className="px-[12px] py-[16px] text-center text-[12px] text-textItemBlur">
                {isValidating ? 'Loading…' : 'No notifications yet'}
              </div>
            ) : (
              (list?.notifications ?? []).map((item) => (
                <NotificationRow key={item.id} item={item} isNew={isNew(item.createdAt)} />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
