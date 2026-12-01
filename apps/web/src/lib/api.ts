// NetAmplify Web — API client.
//
// Thin fetch wrapper that talks to the existing NestJS backend (port 3000).
// Adds the JWT Bearer header when a token is supplied.
//
// Adaptation from Postiz: Postiz uses a custom `load` fetcher + SWR. This is
// the equivalent for Next.js App Router — usable from both Server Components
// (pass token read from cookies()) and Client Components (pass token from
// the auth context).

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

// Typed API helpers matching the NestJS backend endpoints.
export const api = {
  auth: {
    signup: (email: string, password: string, name: string) =>
      apiFetch<{ user: User; accessToken: string; expiresAt: string }>(
        '/api/auth/signup',
        { method: 'POST', body: JSON.stringify({ email, password, name }) },
      ),
    login: (email: string, password: string) =>
      apiFetch<{ user: User; accessToken: string; expiresAt: string }>(
        '/api/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) },
      ),
    me: (token: string) =>
      apiFetch<User>('/api/auth/me', {}, token),
  },
};

export interface User {
  id: string;
  email: string;
  name: string;
}
