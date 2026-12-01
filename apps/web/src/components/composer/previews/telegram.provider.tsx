'use client';

// NetAmplify Web — Telegram preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/telegram/telegram.provider.tsx
// — the whole postiz provider is `withProvider({ maximumCharacters: 4096,
// CustomPreviewComponent: undefined })`, i.e. the GeneralPreviewComponent
// fallback with no channel settings. NetAmplify keeps exactly that (the
// composer passes the NetAmplify backend TELEGRAM charLimit, same 4096).

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const TelegramPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return <GeneralPreviewComponent maximumCharacters={props.maximumCharacters} />;
};
