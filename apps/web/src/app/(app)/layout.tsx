import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ReactNode } from 'react';

import { AuthProvider } from '@/lib/auth';
import { LayoutShell } from '@/components/layout/shell';

// (app) route group — every page behind the shell.
// Server-side guard: no token cookie → /login (mirrors the Vite app's
// RequireAuth). The client AuthProvider then loads /auth/me for the user
// object; a 401 there clears the cookie and redirects.

export default async function AppLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get('netamplify_token')?.value;
  if (!token) {
    redirect('/login');
  }

  return (
    <AuthProvider>
      <LayoutShell>{children}</LayoutShell>
    </AuthProvider>
  );
}
