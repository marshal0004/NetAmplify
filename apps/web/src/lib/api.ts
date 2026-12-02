// NetAmplify Web — API client.
//
// Thin fetch wrapper that talks to the existing NestJS backend (port 3000).
// Adds the JWT Bearer header when a token is supplied.
//
// Endpoint shapes mirror apps/frontend/src/lib/api.ts (the Vite app) —
// same paths, same response schemas (zod-checked there, typed here).
// The User type gains an optional `role` for the M8 admin gating.

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  });

  if (!resp.ok) {
    let message = resp.statusText;
    let code: string | undefined;
    try {
      const body = await resp.json();
      message = body?.error?.message || body?.message || message;
      code = body?.error?.code;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(resp.status, message, code);
  }

  if (resp.status === 204) return undefined as T;
  return resp.json() as Promise<T>;
}

export interface User {
  id: string;
  email: string;
  name: string;
  /** 'ADMIN' when the account is an admin; missing/null = normal user (M8). */
  role?: string | null;
}

export interface Connection {
  id: string;
  platform: string;
  type: string;
  platformUsername: string | null;
  platformAccountId: string;
  status: string;
  scopes: string[];
  lastUsedAt: string | null;
  lastValidatedAt: string | null;
  configured: boolean;
  tier: string;
  connectedAt: string;
}

export interface PostCard {
  id: string;
  title: string;
  summary: string;
  description: string;
  techStack: string[];
  repoUrl: string | null;
  liveUrl: string | null;
  imageUrl: string | null;
  mediaUrls?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PostCardList {
  items: PostCard[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Preview {
  platform: string;
  formatted: {
    title?: string;
    body?: string;
    url?: string;
    hashtags?: string[];
    charCount: number;
    limit: number;
  };
}

/** One AI-written post for a single platform (Dialog #1 output). */
export interface AiPlatformContent {
  body: string;
  tags: string[];
}

/** Map of platform enum value → AI content. One entry per requested platform. */
export type AiContentMap = Partial<Record<string, AiPlatformContent>>;

/** AI scheduling suggestion (Dialog #2 → "Use AI-suggested time"). */
export interface ScheduleSuggestion {
  scheduledAt: string;
  rationale: string;
}

export interface PostTarget {
  id: string;
  platform: string;
  status: 'QUEUED' | 'PUBLISHING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
  error?: string | null;
  platformPostUrl?: string | null;
  attempts?: number;
  publishedAt?: string | null;
}

/**
 * The PostCard projection the posts endpoints include when available
 * (M3: id/title/summary; M4 adds description/techStack for the drawer).
 */
export interface PostCardRef {
  id: string;
  title: string;
  summary: string;
  description: string;
  techStack: string[];
}

export interface Post {
  post: {
    id: string;
    createdAt: string;
    /** postCard linkage + scheduling time — additive M3 calendar fields. */
    postCardId?: string;
    scheduledAt?: string | null;
    postCard?: PostCardRef | null;
    targets: PostTarget[];
  };
}

export interface PostList {
  items: Post[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PlatformConfig {
  platform: string;
  name: string;
  charLimit: number;
  rateLimitPerMinute: number | null;
  markdownSupported: boolean;
  imageSupported: boolean;
  maxImages: number;
}

export interface MediaItem {
  filename: string;
  url: string;
  mimeType: string;
  size: number;
  isVideo: boolean;
  uploadedAt: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  postCardIds?: string[];
}

/** Safe user row from GET /api/admin/users (ADMIN only; 403 otherwise). */
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

/** Platform id → dashed URL path (TWITTER_COOKIE → twitter-cookie). */
function platformPath(platform: string) {
  return platform.toLowerCase().replace(/_/g, '-');
}

// Typed API helpers matching the NestJS backend endpoints.
export const api = {
  auth: {
    signup: (email: string, password: string, name: string) =>
      apiFetch<{ user: User; accessToken: string; expiresAt: number }>(
        '/api/auth/signup',
        { method: 'POST', body: JSON.stringify({ email, password, name }) },
      ),
    login: (email: string, password: string) =>
      apiFetch<{ user: User; accessToken: string; expiresAt: number }>(
        '/api/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) },
      ),
    me: (token: string) => apiFetch<User>('/api/auth/me', {}, token),
    logout: (token: string) =>
      apiFetch<void>('/api/auth/logout', { method: 'POST' }, token),
  },
  connections: {
    list: (token: string) =>
      apiFetch<Connection[]>('/api/connections', {}, token),
    connect: (
      token: string,
      platform: string,
      data: Record<string, string>,
    ) =>
      apiFetch<{ id: string; username: string }>(
        `/api/connections/${platformPath(platform)}`,
        { method: 'POST', body: JSON.stringify(data) },
        token,
      ),
    disconnect: (token: string, platform: string) =>
      apiFetch<void>(
        `/api/connections/${platformPath(platform)}`,
        { method: 'DELETE' },
        token,
      ),
    /** OAuth start — returns the platform authorize URL (full-page redirect). */
    oauthStart: (platform: string) =>
      `${BACKEND_URL}/api/oauth/${platform.toLowerCase()}/start`,
    /** X (Twitter) one-click browser login (blocks up to 5 minutes). */
    captureTwitter: (token: string) =>
      apiFetch<{ id: string; username: string }>(
        '/api/connections/twitter-cookie/capture',
        { method: 'POST' },
        token,
      ),
  },
  postcards: {
    list: (token: string, page = 1, pageSize = 12) =>
      apiFetch<PostCardList>(
        `/api/postcards?page=${page}&pageSize=${pageSize}`,
        {},
        token,
      ),
    get: (token: string, id: string) =>
      apiFetch<PostCard>(`/api/postcards/${id}`, {}, token),
    create: (
      token: string,
      data: {
        title: string;
        summary: string;
        description: string;
        techStack?: string[];
        repoUrl?: string;
        liveUrl?: string;
        imageUrl?: string;
        mediaUrls?: string[];
      },
    ) =>
      apiFetch<PostCard>('/api/postcards', {
        method: 'POST',
        body: JSON.stringify(data),
      }, token),
    update: (
      token: string,
      id: string,
      data: Partial<{
        title: string;
        summary: string;
        description: string;
        techStack: string[];
        repoUrl: string | null;
        liveUrl: string | null;
        imageUrl: string | null;
        mediaUrls: string[];
      }>,
    ) =>
      apiFetch<PostCard>(`/api/postcards/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }, token),
    remove: (token: string, id: string) =>
      apiFetch<void>(`/api/postcards/${id}`, { method: 'DELETE' }, token),
    preview: (token: string, id: string, platform: string) =>
      apiFetch<Preview>(
        `/api/postcards/${id}/preview?platform=${encodeURIComponent(platform)}`,
        {},
        token,
      ),
    /**
     * Dialog #1 → Option A. Runs the VLM (analyze image) → LLM (write unique
     * copy per platform) pipeline. Returns one { body, tags } per platform.
     */
    generateAiContent: (
      token: string,
      id: string,
      platforms: string[],
    ) =>
      apiFetch<{ content: AiContentMap }>(
        `/api/postcards/${id}/generate-ai-content`,
        { method: 'POST', body: JSON.stringify({ platforms }) },
        token,
      ),
    /**
     * Dialog #2 → "Use AI-suggested time". Gemini picks the best single
     * posting time across the selected platforms.
     */
    suggestSchedule: (
      token: string,
      id: string,
      platforms: string[],
      title?: string,
    ) =>
      apiFetch<ScheduleSuggestion>(
        `/api/postcards/${id}/suggest-schedule`,
        {
          method: 'POST',
          body: JSON.stringify({ platforms, ...(title ? { title } : {}) }),
        },
        token,
      ),
  },
  upload: {
    /** Upload a single image/video to POST /api/upload (multipart).
     *
     * Raw fetch (NOT apiFetch): FormData must NOT get a Content-Type header —
     * the browser sets multipart/form-data + boundary itself, and apiFetch
     * would force application/json.
     *
     * Mirrors the Vite app's PostCardComposer upload (same endpoint, same
     * Bearer auth). Allowed: .jpg .jpeg .png .gif .webp .mp4, ≤50MB
     * (upload.controller ALLOWED_EXTENSIONS / MAX_FILE_SIZE). */
    uploadFile: async (
      token: string,
      file: File,
    ): Promise<{ url: string; filename: string; size: number; mimeType: string }> => {
      const formData = new FormData();
      formData.append('file', file);
      const resp = await fetch(`${BACKEND_URL}/api/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!resp.ok) {
        let message = resp.statusText;
        let code: string | undefined;
        try {
          const body = await resp.json();
          message = body?.error?.message || body?.message || message;
          code = body?.error?.code;
        } catch {
          /* non-JSON error body — keep statusText */
        }
        throw new ApiError(resp.status, message, code);
      }
      return resp.json();
    },
  },
  publish: {
    /** X cookie-mode test publish via the Playwright endpoint. */
    testPublishTwitter: (token: string) =>
      apiFetch<{ id: string; url: string; success: boolean; error?: string }>(
        '/api/publish/twitter-cookie-web',
        {
          method: 'POST',
          body: JSON.stringify({
            title: 'Test Post from NetAmplify',
            body: `Hello from NetAmplify! This is a test post via Playwright (real Chrome TLS). ${new Date().toISOString()}`,
            url: 'https://github.com/marshal0004/NetAmplify',
            hashtags: ['netamplify', 'test'],
          }),
        },
        token,
      ),
    publish: (
      token: string,
      postCardId: string,
      platforms: Array<{
        platform: string;
        options?: Record<string, unknown>;
        /** Per-platform AI copy override (Dialog #1 output). */
        aiContent?: { body: string; tags?: string[] };
      }>,
      requestId?: string,
      scheduledAt?: string,
    ) =>
      apiFetch<Post>(`/api/postcards/${postCardId}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          platforms,
          ...(requestId ? { requestId } : {}),
          ...(scheduledAt ? { scheduledAt } : {}),
        }),
      }, token),
    list: (
      token: string,
      page = 1,
      pageSize = 20,
      filters?: { platform?: string; status?: string },
    ) => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (filters?.platform) params.set('platform', filters.platform);
      if (filters?.status) params.set('status', filters.status);
      return apiFetch<PostList>(`/api/posts?${params}`, {}, token);
    },
    get: (token: string, id: string) =>
      apiFetch<Post>(`/api/posts/${id}`, {}, token),
    /** M3 drag-reschedule: PATCH /api/posts/:id { scheduledAt } → updated post. */
    reschedule: (token: string, postId: string, scheduledAt: string) =>
      apiFetch<Post>(
        `/api/posts/${postId}`,
        { method: 'PATCH', body: JSON.stringify({ scheduledAt }) },
        token,
      ),
    /** M3 cancel: DELETE /api/posts/:id → 204 (post + targets deleted). */
    cancel: (token: string, postId: string) =>
      apiFetch<void>(`/api/posts/${postId}`, { method: 'DELETE' }, token),
    retry: (token: string, postId: string, targetId: string) =>
      apiFetch<{ id: string; status: string }>(
        `/api/posts/${postId}/targets/${targetId}/retry`,
        { method: 'POST' },
        token,
      ),
  },
  platforms: {
    list: (token: string) =>
      apiFetch<PlatformConfig[]>('/api/platforms', {}, token),
  },
  media: {
    list: (token: string) =>
      apiFetch<MediaItem[]>('/api/media', {}, token),
    remove: (token: string, filename: string) =>
      apiFetch<void>(`/api/media/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      }, token),
  },
  tags: {
    list: (token: string) => apiFetch<Tag[]>('/api/tags', {}, token),
    create: (token: string, name: string, color: string) =>
      apiFetch<Tag>('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ name, color }),
      }, token),
    update: (token: string, id: string, name: string, color: string) =>
      apiFetch<Tag>(`/api/tags/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, color }),
      }, token),
    remove: (token: string, id: string) =>
      apiFetch<void>(`/api/tags/${id}`, { method: 'DELETE' }, token),
    attach: (token: string, postCardId: string, tagId: string) =>
      apiFetch<{ ok: true }>(`/api/postcards/${postCardId}/tags`, {
        method: 'POST',
        body: JSON.stringify({ tagId }),
      }, token),
    detach: (token: string, postCardId: string, tagId: string) =>
      apiFetch<{ ok: true }>(`/api/postcards/${postCardId}/tags/${tagId}`, {
        method: 'DELETE',
      }, token),
  },
  admin: {
    /** GET /api/admin/users — ADMIN only (403 for everyone else). */
    users: (token: string) =>
      apiFetch<AdminUser[]>('/api/admin/users', {}, token),
  },
};
