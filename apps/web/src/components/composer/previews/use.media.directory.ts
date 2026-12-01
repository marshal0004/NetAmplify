'use client';

// NetAmplify Web — useMediaDirectory (M5 previews).
//
// Ported verbatim from postiz
// libraries/react-shared-libraries/src/helpers/use.media.directory.ts — in
// postiz this maps media ids to the upload directory; NetAmplify preview
// media are absolute URLs already, so it stays the identity it is upstream.

import { useCallback } from 'react';
export const useMediaDirectory = () => {
  const set = useCallback((path: string) => {
    return path;
  }, []);
  return {
    set,
  };
};
