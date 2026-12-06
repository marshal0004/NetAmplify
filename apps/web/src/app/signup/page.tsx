'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { AnimatedButton } from '@/components/ui/animated-button';

const COOKIE_NAME = 'netamplify_token';
const COOKIE_MAX_AGE = 7 * 24 * 3600;

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { accessToken } = await api.auth.signup(email, password, name);
      document.cookie = `${COOKIE_NAME}=${accessToken}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-newBgColor px-4">
      <div className="w-full max-w-md rounded-2xl border border-newBorder bg-newBgColorInner p-8 shadow-xl">
        <h1 className="mb-6 text-center text-2xl font-bold text-btnText">
          Create your NetAmplify account
        </h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm text-btnText">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-[10px] border border-nxBorder bg-nxSurface2 px-3 py-2 text-btnText placeholder:text-textItemBlur focus:border-btnPrimary focus:outline-none focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
              placeholder="Your name"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm text-btnText">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-[10px] border border-nxBorder bg-nxSurface2 px-3 py-2 text-btnText placeholder:text-textItemBlur focus:border-btnPrimary focus:outline-none focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm text-btnText">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-[10px] border border-nxBorder bg-nxSurface2 px-3 py-2 text-btnText placeholder:text-textItemBlur focus:border-btnPrimary focus:outline-none focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
              placeholder="At least 6 characters"
            />
          </div>
          {error && (
            <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">
              {error}
            </p>
          )}
          <AnimatedButton type="submit" disabled={loading} className="w-full">
            {loading ? 'Creating account…' : 'Sign up'}
          </AnimatedButton>
        </form>
        <p className="mt-4 text-center text-sm text-textItemBlur">
          Already have an account?{' '}
          <a href="/login" className="text-btnPrimary hover:underline">
            Log in
          </a>
        </p>
      </div>
    </div>
  );
}
