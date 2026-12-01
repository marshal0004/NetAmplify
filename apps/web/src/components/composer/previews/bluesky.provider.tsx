'use client';

// NetAmplify Web — Bluesky preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/bluesky/bluesky.provider.tsx
// — the postiz provider declares NO CustomPreviewComponent (GeneralPreview
// fallback) with maximumCharacters 300 and a ThreadFinisher settings
// component. NetAmplify: same fallback preview (composer passes the
// backend BLUESKY charLimit, same 300); the ThreadFinisher setting has no
// NetAmplify surface — dropped, logged.

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const BlueskyPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return <GeneralPreviewComponent maximumCharacters={props.maximumCharacters} />;
};
