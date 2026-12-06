'use client';

// NetAmplify Web — per-route animated background switcher.
//
// There is ONE .nx-bg element (mounted once in the root layout so the SVG
// animation never restarts on navigation). This component switches its
// `data-bg` pattern per in-app tab, and keeps <html data-theme> in sync with
// the live theme — the dark/light toggle (ModeComponent) is client-side, so the
// server-rendered data-theme would otherwise go stale on toggle and bgs.css
// would keep serving the wrong (light/dark) SVG.
//
// Patterns are chosen per tab from the 11 in /public/netamplify-bg/backgrounds
// (light/medium weights for frequently-used routes; the heaviest styles are
// reserved). See bgsetup.md.

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useTheme } from '@/lib/theme';

const BG_MAP: Record<string, string> = {
  '/dashboard': 'orbit-core',
  '/calendar': 'neon-circuit',
  '/history': 'svg-waves',
  '/connections': 'glow-network',
  '/settings': 'hex-pulse',
  '/analytics': 'galaxy-spiral',
  '/tags': 'neon-waves',
  '/compose': 'aurora-ribbons',
};
const DEFAULT_BG = 'orbit-core';

declare global {
  interface Window {
    NXBG?: { set: (o: { bg?: string; accent?: string; theme?: string }) => void };
  }
}

export function BgByRoute(): null {
  const pathname = usePathname();
  const { mode } = useTheme();

  // Sync the live theme to <html data-theme> so bgs.css picks the right SVG.
  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      mode === 'light' ? 'light' : 'dark',
    );
  }, [mode]);

  // Switch the background pattern on route change. NXBG.set (from bg.js) also
  // applies the mobile heavy-style fallback; if bg.js hasn't loaded yet we set
  // the attributes directly so the right SVG shows on first paint.
  useEffect(() => {
    const bg = BG_MAP[pathname] || DEFAULT_BG;
    const el = document.querySelector('.nx-bg');
    if (el) {
      el.setAttribute('data-want', bg);
      el.setAttribute('data-bg', bg);
    }
    if (typeof window !== 'undefined' && window.NXBG?.set) {
      window.NXBG.set({ bg });
    }
  }, [pathname]);

  return null;
}
