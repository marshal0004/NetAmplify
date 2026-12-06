'use client';

// NetAmplify Web — client-side auth context.
//
// Stores the JWT in a cookie (not localStorage) so Server Components can read
// it via next/headers cookies(). The Vite app used localStorage; this is the
// adaptation for Next.js App Router.
//
// Adaptation from Postiz: Postiz uses an httpOnly `auth` cookie set by the
// backend middleware. NetAmplify's NestJS backend returns the JWT in the
// response body, so the client sets the cookie here.

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { api, type User, ApiError } from './api';
import { bootstrapUserTimezone } from './timezone';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>(null!);

const COOKIE_NAME = 'netamplify_token';
const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 3600; // 7 days (matches backend JWT expiry)

function setCookie(name: string, value: string, maxAgeSeconds: number) {
  document.cookie = `${name}=${value}; path=/; max-age=${maxAgeSeconds}; samesite=lax`;
}

function getCookie(name: string): string | undefined {
  const match = document.cookie.match(
    new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'),
  );
  return match ? decodeURIComponent(match[1]) : undefined;
}

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const token = getCookie(COOKIE_NAME);
    if (!token) {
      setLoading(false);
      return;
    }
    api.auth
      .me(token)
      .then((u) => {
        // postiz layout.component.tsx bootstrap: apply the saved timezone
        // BEFORE anything renders a date (calendar, drawer, best-times).
        bootstrapUserTimezone(u.timezoneName);
        setUser(u);
      })
      .catch(() => {
        clearCookie(COOKIE_NAME);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const { user, accessToken } = await api.auth.login(email, password);
      setCookie(COOKIE_NAME, accessToken, COOKIE_MAX_AGE_SECONDS);
      setUser(user);
      router.push('/dashboard');
    },
    [router],
  );

  const signup = useCallback(
    async (email: string, password: string, name: string) => {
      const { user, accessToken } = await api.auth.signup(email, password, name);
      setCookie(COOKIE_NAME, accessToken, COOKIE_MAX_AGE_SECONDS);
      setUser(user);
      router.push('/dashboard');
    },
    [router],
  );

  const logout = useCallback(() => {
    clearCookie(COOKIE_NAME);
    setUser(null);
    router.push('/login');
  }, [router]);

  return (
    <AuthContext.Provider value={{ user, loading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Read the raw JWT from the cookie (OAuth redirects + raw fetch calls). */
export function getTokenCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return getCookie(COOKIE_NAME);
}

export { ApiError };
