'use client';

// NetAmplify Web — VideoOrImage (M5 previews).
//
// Ported verbatim from postiz
// libraries/react-shared-libraries/src/helpers/video.or.image.tsx — renders a
// <video> for .mp4 sources and an <img> otherwise, filling its box. The
// postiz `clsx` import stays (clsx is installed).

import { FC } from 'react';
import clsx from 'clsx';
import { hasExtension } from '@/lib/has.extension';

export const VideoOrImage: FC<{
  src: string;
  autoplay: boolean;
  isContain?: boolean;
  imageClassName?: string;
  videoClassName?: string;
}> = (props) => {
  const { src, autoplay, isContain, imageClassName, videoClassName } = props;
  if (hasExtension(src, 'mp4')) {
    return (
      <video
        src={src}
        autoPlay={autoplay}
        className={clsx('w-full h-full', videoClassName)}
        muted={true}
        loop={true}
      />
    );
  }
  return (
    <img
      className={clsx(
        isContain ? 'object-contain' : 'object-cover',
        'w-full h-full',
        imageClassName
      )}
      src={src}
    />
  );
};
