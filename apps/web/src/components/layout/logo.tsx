'use client';

// NetAmplify Web — sidebar logo.
//
// Ported from postiz apps/frontend/src/components/new-layout/logo.tsx
// (a 40px mark + wordmark link home). The mark is now the animated
// NetAmplify SVG (public/netamplify-logo.svg — draw-in N, popping nodes,
// expanding rings, 7s loop); SVG CSS animations run inside <img>, so
// no inline-SVG machinery is needed here.

import Link from 'next/link';

export const Logo = () => {
  return (
    <Link
      href="/dashboard"
      className="flex flex-col gap-[2px] items-center"
      aria-label="NetAmplify home"
    >
      <img
        src="/netamplify-logo.svg"
        alt="NetAmplify logo"
        width={40}
        height={40}
        className="w-[40px] h-[40px] rounded-[10px]"
      />
      <div className="text-[9px] font-[600] text-textItemBlur text-center leading-[1.1]">
        NetAmplify
      </div>
    </Link>
  );
};
