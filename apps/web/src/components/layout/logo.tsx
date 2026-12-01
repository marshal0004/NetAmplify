'use client';

// NetAmplify Web — sidebar logo.
//
// Ported from postiz apps/frontend/src/components/new-layout/logo.tsx
// (a 40px mark + wordmark link home). Adaptation: postiz ships its own
// logo.svg; NetAmplify uses a text mark (letter N on the primary token) —
// no image asset exists for the brand yet.

import Link from 'next/link';

export const Logo = () => {
  return (
    <Link
      href="/dashboard"
      className="flex flex-col gap-[2px] items-center"
      aria-label="NetAmplify home"
    >
      <div className="w-[40px] h-[40px] rounded-[10px] bg-btnPrimary flex items-center justify-center">
        <span className="text-btnText text-[20px] font-[800] leading-none">N</span>
      </div>
      <div className="text-[9px] font-[600] text-textItemBlur text-center leading-[1.1]">
        NetAmplify
      </div>
    </Link>
  );
};
