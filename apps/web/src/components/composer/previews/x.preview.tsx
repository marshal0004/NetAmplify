'use client';

// NetAmplify Web — X preview (M5 previews).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/x/x.provider.tsx — the
// postiz X provider declares NO CustomPreviewComponent, so it renders the
// GeneralPreviewComponent fallback; its X-specific bits are the character
// rules (280 for a post, 4000 for an article) and inline images. NetAmplify:
//   - maximumCharacters: 280 — NetAmplify's backend PLATFORM_CONFIG X
//     charLimit (postiz's 4000 article mode has no NetAmplify surface; the
//     composer has a single post type)
//   - the identifier ('x') reaches the general preview through the
//     IntegrationContext, so postiz's twitter-text weighted length +
//     textSlicer cropping still apply (count.length.ts port)
//   - media: the general preview's flex row is postiz's, but the real X
//     1-4 grid is a postiz gap — so X routes media through the postflare
//     MediaGrid fallback (media.grid.tsx)
//   - the provider's settings (who-can-reply, community, article covers,
//     AI/partnership flags, ThreadFinisher) are postiz channel settings
//     NetAmplify does not collect — dropped, logged

import { FC } from 'react';
import { GeneralPreviewComponent } from './general.preview';

export const XPreview: FC<{
  maximumCharacters?: number;
}> = (props) => {
  return (
    <GeneralPreviewComponent
      maximumCharacters={props.maximumCharacters}
      mediaGrid
    />
  );
};
