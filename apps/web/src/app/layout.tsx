import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { ReactNode } from 'react';
import clsx from 'clsx';
import { ThemeProvider } from '@/lib/theme';

export const metadata: Metadata = {
  title: 'NetAmplify',
  description: 'Post once. Get seen everywhere.',
};

// Root layout — mirrors Postiz's (app)/layout.tsx pattern:
//   - `dark`/`light` class on <body> (Postiz default is dark, colors.scss
//     :root .dark/.light); the persisted `mode` cookie is read server-side
//     so the first paint already has the right theme (no flash).
//   - body bg/text use Postiz tokens via globals.css @layer base
export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const mode = cookieStore.get('mode')?.value;
  const themeClass = mode === 'light' ? 'light' : 'dark';

  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className={clsx(themeClass, 'text-primary !bg-primary min-h-screen')}>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
