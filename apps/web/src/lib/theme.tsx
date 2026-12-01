'use client';

// NetAmplify Web — theme provider.
//
// Ported from postiz apps/frontend/src/components/layout/mode.component.tsx:
//   - a `mode` cookie ('dark' | 'light'), default dark
//   - the class is set on <body> (postiz pattern, colors.scss :root .dark/.light)
//   - persisted preference, no media query
// Adaptation: react-use-cookie is replaced with plain document.cookie so the
// web app keeps its dependency list minimal; the class toggle + cookie name
// are kept identical.

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

type Mode = 'dark' | 'light';

interface ThemeContextType {
  mode: Mode;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextType>({
  mode: 'dark',
  toggle: () => {},
});

const MODE_COOKIE = 'mode';

function readModeCookie(): Mode | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(
    new RegExp('(?:^|; )' + MODE_COOKIE + '=([^;]*)'),
  );
  const value = match ? decodeURIComponent(match[1]) : undefined;
  return value === 'dark' || value === 'light' ? value : undefined;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>('dark');

  // Read the persisted preference on mount (postiz: useCookie('mode', 'dark')).
  useEffect(() => {
    const stored = readModeCookie();
    if (stored) setMode(stored);
  }, []);

  // postiz mode.component.tsx: body class swap on every mode change.
  useEffect(() => {
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(mode);
  }, [mode]);

  const toggle = useCallback(() => {
    setMode((prev) => {
      const next: Mode = prev === 'dark' ? 'light' : 'dark';
      document.cookie = `${MODE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
