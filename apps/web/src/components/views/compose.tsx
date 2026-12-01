'use client';

// NetAmplify Web — Compose view (M5).
//
// Thin standalone wrapper around the composer (convention #8: a view
// component the route page reuses). The composer renders inline
// (variant="page", the postiz manage.modal layout without the overlay);
// closing or publishing routes to the calendar (where the post shows up).

import { useRouter } from 'next/navigation';
import { ComposerModal } from '@/components/composer/composer-modal';
import { getTokenCookie } from '@/lib/auth';

export function ComposeView() {
  const router = useRouter();
  const token = getTokenCookie();

  if (!token) {
    // the (app) route-group guard owns the redirect
    return null;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <ComposerModal
        open
        variant="page"
        onClose={() => router.push('/calendar')}
        onPublished={() => router.push('/calendar')}
      />
    </div>
  );
}
