// NetAmplify Vite frontend — PlatformIcon component.
//
// Maps NetAmplify's Platform enum values to Postiz's platform PNG logo files
// (public/icons/platforms/*.png, AGPL-3.0, ported from Postiz).
//
// Adaptation from Postiz PlatformIcon: Postiz uses lowercase identifiers
// (discord, devto, x); NetAmplify uses uppercase enum values (DISCORD,
// TWITTER_COOKIE). This component does the mapping + renders the same <img>.
//
// Missing platform → renders a colored circle with the first letter (fallback).

import { FC } from 'react';

// NetAmplify Platform enum → Postiz PNG filename (without extension).
const PLATFORM_ICON: Record<string, { file: string; color: string }> = {
  DISCORD: { file: 'discord', color: '#5865F2' },
  DEVTO: { file: 'devto', color: '#0A0A0A' },
  TELEGRAM: { file: 'telegram', color: '#26A5E4' },
  BLUESKY: { file: 'bluesky', color: '#0085FF' },
  LINKEDIN: { file: 'linkedin', color: '#0A66C2' },
  TWITTER_COOKIE: { file: 'x', color: '#000000' },
  TWITTER: { file: 'x', color: '#000000' },
  FACEBOOK: { file: 'facebook', color: '#1877F2' },
  INSTAGRAM: { file: 'instagram', color: '#E4405F' },
  YOUTUBE: { file: 'youtube', color: '#FF0000' },
  THREADS: { file: 'threads', color: '#000000' },
};

export const PlatformIcon: FC<{
  platform: string;
  size?: number;
  className?: string;
}> = ({ platform, size = 24, className = '' }) => {
  const info = PLATFORM_ICON[platform];

  if (!info) {
    // Fallback: colored circle with first letter.
    const letter = platform.charAt(0);
    return (
      <span
        className={`inline-flex items-center justify-center rounded-lg text-white font-bold ${className}`}
        style={{ width: size, height: size, backgroundColor: '#6b7280', fontSize: size * 0.5 }}
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      src={`/icons/platforms/${info.file}.png`}
      alt={platform}
      width={size}
      height={size}
      className={`rounded-lg object-contain ${className}`}
    />
  );
};
