import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { ReactNode } from 'react';
import Script from 'next/script';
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
//
// M11 animated SVG backgrounds: one .nx-bg element mounted once here so the
// SVG animation does not restart on route change. The pattern is switched per
// in-app tab by <BgByRoute/> in (app)/layout. bgs.css + bg.js live in
// /public/netamplify-bg (CSS in public/ cannot be imported, so it is loaded
// via a <link> + next/script). <html> carries data-accent (violet = brand)
// and data-theme (synced live by BgByRoute on toggle) so bgs.css picks the
// right SVG variant. body is transparent so the z-index:-1 background shows;
// landing keeps its own opaque .pf root surface so it is unaffected.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const mode = cookieStore.get('mode')?.value;
  const themeClass = mode === 'light' ? 'light' : 'dark';

  return (
    <html lang="en" data-scroll-behavior="smooth" data-accent="violet" data-theme={themeClass === 'light' ? 'light' : 'dark'}>
      <body className={clsx(themeClass, 'text-primary min-h-screen')}>
        <link rel="stylesheet" href="/netamplify-bg/bgs.css" />
        <div className="nx-bg" data-bg="orbit-core" aria-hidden="true" />
        <ThemeProvider>{children}</ThemeProvider>
        <Script src="/netamplify-bg/bg.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
