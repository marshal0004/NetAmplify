'use client';

// NetAmplify Web — PostRow (M3, extended in M4).
//
// Ported from postflare src/components/posts/PostRow.tsx — the compact
// clickable row: leading avatar, excerpt, meta line, trailing slot. Adapted
// to NetAmplify's Post model (postflare: account + content; NetAmplify:
// targets[] with platforms + postCard title binding) and restyled in
// Postiz tokens (postflare used zinc-* classes; apps/web mandates Postiz
// token classes — see CONVENTIONS.md #6):
//   AccountAvatar → the platform icons of the post's targets
//   content excerpt → the bound PostCard title
//   account name → the target platform names
//   usePostDrawer().openPost → open the first live platformPostUrl
//   cn → clsx
// M4: optional `onOpen` prop — when provided, the click opens the caller's
// drawer (the real PostDrawer port) instead of the live URL; the M3
// default (open platformPostUrl) is kept for call sites without a drawer.

import type { ReactNode } from 'react';
import clsx from 'clsx';
import { PlatformIcon } from '@/components/PlatformIcon';
import { platformIcon, platformName } from '@/lib/platforms';
import {
  postDate,
  postState,
  postTitle,
  type CalendarPost,
} from '@/lib/posts';

const STATUS_CLASS: Record<string, string> = {
  QUEUED: 'text-newTableTextFocused',
  PUBLISHED: 'text-green-400',
  ERROR: 'text-red-400',
};

/** Compact clickable row: platform icons, title, meta line, trailing slot. */
export function PostRow({
  post,
  meta,
  trailing,
  className,
  onOpen,
}: {
  post: CalendarPost;
  meta?: ReactNode;
  trailing?: ReactNode;
  className?: string;
  /** M4: open the PostDrawer instead of the live platformPostUrl. */
  onOpen?: (post: CalendarPost) => void;
}) {
  const state = postState(post);
  const title = postTitle(post);
  const targets = post.targets;
  const liveUrl = targets.find((t) => t.platformPostUrl)?.platformPostUrl;

  const openPost = () => {
    if (onOpen) {
      onOpen(post);
    } else if (liveUrl) {
      window.open(liveUrl, '_blank');
    }
  };

  return (
    <div
      className={clsx(
        'group flex items-start gap-[10px] px-[10px] py-[10px] transition border-b border-nxHairline last:border-b-0 hover:bg-boxHover',
        className,
      )}
    >
      {/* platform icons of the post's targets (postflare: account avatar) */}
      <div className="flex shrink-0 items-center gap-[4px] mt-[2px]">
        {targets.slice(0, 3).map((t) => (
          <PlatformIcon
            key={t.id}
            identifier={platformIcon(t.platform)}
            size={20}
            className="w-[20px] h-[20px] rounded-[4px]"
            iconClassName="rounded-[4px]"
          />
        ))}
        {targets.length > 3 && (
          <span className="text-[11px] text-textItemBlur">
            +{targets.length - 3}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={openPost}
        aria-label={onOpen ? `Open post details: ${title || 'untitled post'}` : liveUrl ? 'Open post' : 'This post has no live link yet'}
        title={onOpen ? 'Open post details' : liveUrl ? 'Open post' : 'This post has no live link yet'}
        className={clsx(
          'min-w-0 flex-1 text-start focus:outline-none',
          (onOpen || liveUrl) && 'cursor-pointer',
        )}
      >
        <p className="truncate text-[14px] font-[500] text-newTextColor group-hover:text-btnPrimary">
          {title ? (
            title
          ) : (
            <span className="italic text-textItemBlur">(no title)</span>
          )}
        </p>
        <div className="mt-[2px] flex flex-wrap items-center gap-x-[6px] text-[12px] text-textItemBlur">
          <span className="truncate">
            {targets.map((t) => platformName(t.platform)).join(', ') ||
              'No platforms'}
          </span>
          <span aria-hidden>·</span>
          <span className={clsx(STATUS_CLASS[state], 'font-[600]')}>
            {state === 'QUEUED'
              ? 'Scheduled'
              : state === 'PUBLISHED'
                ? 'Published'
                : 'Failed'}
          </span>
          <span aria-hidden>·</span>
          <span className="whitespace-nowrap">
            {postDate(post).format('ddd MMM D, HH:mm')}
          </span>
          {meta && <span aria-hidden>·</span>}
          {meta}
        </div>
      </button>
      {trailing && (
        <div className="flex shrink-0 items-center gap-[6px]">{trailing}</div>
      )}
    </div>
  );
}
