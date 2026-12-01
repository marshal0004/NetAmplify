'use client';

// NetAmplify Web — top bar title.
//
// Ported from postiz apps/frontend/src/components/layout/title.tsx pattern:
// the page title is derived from the current pathname. Adaptation: the title
// list is NetAmplify's routes (no i18n service in the web app).

import { usePathname } from 'next/navigation';

const TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  calendar: 'Calendar',
  history: 'History',
  compose: 'Composer',
  tags: 'Tags',
  analytics: 'Analytics',
  connections: 'Connections',
  settings: 'Settings',
  admin: 'Admin',
};

export const Title = () => {
  const pathname = usePathname();
  const first = (pathname.split('/').filter(Boolean)[0] || 'dashboard') as keyof typeof TITLES;
  return <>{TITLES[first] ?? 'NetAmplify'}</>;
};
