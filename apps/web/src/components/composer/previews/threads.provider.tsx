'use client';

// NetAmplify Web — Threads preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/threads/threads.provider.tsx
// — the postiz provider declares NO CustomPreviewComponent (GeneralPreview
// fallback) with maximumCharacters 500. Its SettingsComponent (made-with-AI
// checkbox + ThreadFinisher) is a postiz channel setting NetAmplify does not
// collect — dropped, logged. The composer passes the NetAmplify backend
// THREADS charLimit (same 500).

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const ThreadsPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return <GeneralPreviewComponent maximumCharacters={props.maximumCharacters} />;
};
