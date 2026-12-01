'use client';

// NetAmplify Web — MediaGrid (M5 previews, the postflare fallback).
//
// Ported from postflare src/components/posts/PlatformPreview.tsx Grid()
// (lines 274-297) — the 1-4 media grid the real X shows (single fills its
// frame, two split in half, 3-4 in a 2x2 with the first spanning, "+N" on
// the fourth). Postiz's previews don't cover this aspect (its general
// preview lays media in a plain flex row), so the milestone routes it here
// as the fallback. Adaptations: zinc/ring classes → postiz tokens
// (border-newTableBorder, rounded-[12px]); postflare's lightbox Cell → the
// postiz previews' <a target="_blank"> media link; ratio() needs image
// dimensions NetAmplify's URL strings don't carry → fixed fallback aspect.

import { FC } from 'react';
import clsx from 'clsx';
import { VideoOrImage } from './video.or.image';
import { useMediaDirectory } from './use.media.directory';

export const MediaGrid: FC<{
  images: Array<{ path: string; id: string }>;
  className?: string;
}> = ({ images, className }) => {
  const mediaDir = useMediaDirectory();
  if (!images.length) return null;

  const shown = images.slice(0, 4);
  const frame = clsx(
    'overflow-hidden border border-newTableBorder rounded-[12px]',
    className
  );

  if (shown.length === 1) {
    return (
      <div className={frame} style={{ aspectRatio: 1 }}>
        <a
          href={mediaDir.set(shown[0].path)}
          target="_blank"
          className="block w-full h-full"
        >
          <VideoOrImage autoplay={true} src={mediaDir.set(shown[0].path)} />
        </a>
      </div>
    );
  }

  return (
    <div
      className={clsx(
        frame,
        'grid aspect-video gap-[2px]',
        shown.length === 2 ? 'grid-cols-2' : 'grid-cols-2 grid-rows-2'
      )}
    >
      {shown.map((image, i) => (
        <div
          key={`${image.id}-${i}`}
          className={clsx(
            'relative min-h-0',
            shown.length === 3 && i === 0 && 'row-span-2'
          )}
        >
          <a
            href={mediaDir.set(image.path)}
            target="_blank"
            className="block w-full h-full"
          >
            <VideoOrImage autoplay={true} src={mediaDir.set(image.path)} />
          </a>
          {i === 3 && images.length > 4 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-lg font-semibold text-white">
              +{images.length - 4}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
