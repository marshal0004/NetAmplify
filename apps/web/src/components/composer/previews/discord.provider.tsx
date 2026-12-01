'use client';

// NetAmplify Web — Discord preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/discord/discord.provider.tsx
// — the postiz provider declares NO CustomPreviewComponent, so it renders
// the GeneralPreviewComponent fallback. NetAmplify adaptations:
//   - maximumCharacters 1980 → the composer passes the NetAmplify backend
//     DISCORD charLimit (4096, lib/platforms.ts) — logged
//   - the SettingsComponent (channel select, DiscordChannelSelect +
//     DiscordDto via react-hook-form) is a postiz channel setting
//     NetAmplify does not collect — dropped, logged

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const DiscordPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return <GeneralPreviewComponent maximumCharacters={props.maximumCharacters} />;
};
