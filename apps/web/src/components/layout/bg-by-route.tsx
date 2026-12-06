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

// M12 density-based assignment (see bgsetup.md + the senior-designer spec):
// full-coverage styles for dense data tabs (the bg shows through the gaps
// between cards/rows), centre-focused styles for sparse tabs. Heavy styles
// (vortex-disc, warp-tunnel, light-streams) are kept OFF long scrolling pages.
const BG_MAP: Record<string, string> = {
  '/dashboard': 'neon-waves', // full-coverage, light
  '/calendar': 'neon-circuit', // full-coverage, light (reference tab — keep)
  '/history': 'hex-pulse', // full-coverage, medium (dense list)
  '/connections': 'orbit-core', // centre-focused, sparse
  '/settings': 'galaxy-spiral', // remaining style, medium
  '/analytics': 'glow-network', // full-coverage, medium (charts + table)
  '/tags': 'svg-waves', // centre-focused, lightest (sparse)
  '/compose': 'aurora-ribbons', // full-coverage, medium (reference tab — keep)
};
const DEFAULT_BG = 'neon-waves';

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
