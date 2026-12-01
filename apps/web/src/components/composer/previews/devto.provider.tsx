'use client';

// NetAmplify Web — Dev.to preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/devto/devto.provider.tsx
// — the postiz provider declares CustomPreviewComponent: undefined (the
// DevtoPreview comment), so it renders the GeneralPreviewComponent fallback
// with maximumCharacters 100000. Its SettingsComponent (title, canonical
// link, cover picture, organization select, DevtoTags) is a postiz channel
// settings form NetAmplify does not collect — dropped, logged. The composer
// passes the NetAmplify backend DEVTO charLimit (70000, lib/platforms.ts).

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const DevtoPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return <GeneralPreviewComponent maximumCharacters={props.maximumCharacters} />;
};
