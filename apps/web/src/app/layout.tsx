import './globals.css';
import type { Metadata } from 'next';
import { ReactNode } from 'react';
import clsx from 'clsx';

export const metadata: Metadata = {
  title: 'NetAmplify',
  description: 'Post once. Get seen everywhere.',
};

// Root layout — mirrors Postiz's (app)/layout.tsx pattern:
//   - `dark` class on <body> (Postiz default, matches colors.scss :root .dark)
//   - body bg/text use Postiz tokens via globals.css @layer base
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={clsx('dark text-primary !bg-primary min-h-screen')}>
        {children}
      </body>
    </html>
  );
}
