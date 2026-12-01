'use client';

// NetAmplify Web — IntegrationContext for the M5 previews.
//
// Ported from postiz
// apps/frontend/src/components/launches/helpers/use.integration.ts — the
// context every provider preview reads (integration + value). NetAmplify
// adaptations:
//   - `integration` is the composer's platform row derived from a
//     connection: { id, name, identifier (postiz icon identifier),
//     picture ('' — NetAmplify connections have no avatar → the postiz
//     '/no-picture.jpg' fallback shows), display (platformUsername) }
//   - `current` replaces the postiz launch-store read
//     useLaunchStore(state => state.current) — 'global' or the connection id
//     of the preview in view (the show.all.providers switcher owns it)
//   - `date` dropped: only the (not ported) devto Canonical settings used it
//   - `title` added: the youtube preview reads the video title from the
//     composer's PostCard title (postiz read it from its settings form)

import { createContext, useContext } from 'react';

export interface ComposerIntegration {
  id: string;
  name: string;
  identifier: string;
  picture: string;
  display?: string;
}

export type IntegrationContextType = {
  integration: ComposerIntegration | undefined;
  allIntegrations: ComposerIntegration[];
  current: string;
  title?: string;
  value: Array<{
    content: string;
    id?: string;
    image?: Array<{
      path: string;
      id: string;
    }>;
  }>;
};

export const IntegrationContext = createContext<IntegrationContextType>({
  integration: undefined,
  value: [],
  current: 'global',
  allIntegrations: [],
});

export const useIntegration = () => useContext(IntegrationContext);
