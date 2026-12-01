// NetAmplify Web — posts view-model helpers (M3 calendar/dashboard/PostRow).
//
// The backend Post model has no title of its own; the calendar binds PostCard
// titles via the additive postCardId/postCard linkage on GET /api/posts. The
// list endpoint takes no date range (only page/pageSize/platform/status), so
// the calendar loads every page once and filters client-side.

import dayjs, { type Dayjs } from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { api, type Post } from './api';

// relativeTime powers the "in 3 days" meta on post rows (calendar + dashboard)
dayjs.extend(relativeTime);

/** A post flattened for views — the inner post of `Post`. */
export type CalendarPost = Post['post'];

export type PostViewState = 'QUEUED' | 'PUBLISHED' | 'ERROR';

/**
 * Derive a postiz-like state from the target statuses:
 * any FAILED → ERROR, any QUEUED/PUBLISHING → QUEUED, else PUBLISHED
 * (SUCCESS/SKIPPED are final).
 */
export function postState(post: CalendarPost): PostViewState {
  if (post.targets.some((t) => t.status === 'FAILED')) {
    return 'ERROR';
  }
  if (
    post.targets.some((t) => t.status === 'QUEUED' || t.status === 'PUBLISHING')
  ) {
    return 'QUEUED';
  }
  return 'PUBLISHED';
}

/** When the post is/was due: scheduledAt, else createdAt (immediate publish). */
export function postDate(post: CalendarPost): Dayjs {
  return dayjs(post.scheduledAt ?? post.createdAt);
}

/** The bound PostCard title ('' when the post has no card linkage). */
export function postTitle(post: CalendarPost): string {
  return post.postCard?.title || '';
}

/** A queued post still waiting for its time. */
export function isUpcoming(post: CalendarPost): boolean {
  return postState(post) === 'QUEUED' && postDate(post).isAfter(dayjs());
}

/**
 * Load the user's posts across every page. The backend caps pageSize at 50,
 * so this loops pages until `total` is covered (safety cap: 20 pages /
 * 1000 posts). Ordered newest-first by createdAt (server ordering).
 */
export async function loadAllPosts(
  token: string,
  maxPages = 20,
): Promise<CalendarPost[]> {
  const items: CalendarPost[] = [];
  let total = Number.POSITIVE_INFINITY;
  for (let page = 1; page <= maxPages && items.length < total; page += 1) {
    const res = await api.publish.list(token, page, 50);
    items.push(...res.items.map((p) => p.post));
    total = res.total;
    if (res.items.length === 0) break;
  }
  return items;
}
