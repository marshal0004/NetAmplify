'use client';

// NetAmplify Web — Composer modal (M5).
//
// Ported from postiz apps/frontend/src/components/new-launch/add.edit.modal.tsx
// + manage.modal.tsx (1651 lines) — the two-column full-screen composer
// layout: left (#social-content, the editor column) / right (the preview
// column) / bottom action bar, with postiz's classes. Adapted to
// NetAmplify's PostCard + publish contract (see ADAPTATIONS.md "M5"):
//   - the postiz launch store (zustand) → this component's React state; the
//     editor, char counts and previews all receive props
//   - post fields: title/summary/description (TipTap) + a media strip
//     (upload images/videos, postflare MediaStrip pattern — no library
//     picker); description is the single "post" (no postiz
//     threads/comments/delays/repeater/tags/sets). The PostCard model's
//     techStack/repoUrl/liveUrl/imageUrl fields stay in the DB (old cards
//     keep their data) but are no longer edited here — the composer
//     rework removed them from the form per the product decision.
//   - per-platform picker: connected platforms ONLY (api.connections.list,
//     the 10 in lib/platforms, X merged to one TWITTER_COOKIE-preferred row)
//   - scheduling: postiz's DatePicker → a native datetime-local input in a
//     postiz-styled wrapper (milestone instruction)
//   - save: postiz's save/draft/update split → Publish Now / Schedule; a
//     NetAmplify post is QUEUED at creation, so there is no draft button
//     (dropped, logged). Publish creates/updates the PostCard first
//     (api.postcards.create/update) then api.publish.publish(cardId,
//     platforms, requestId, scheduledAt?) — editing reuses the card
//   - deletePost/toaster → dropped / inline error banner (M3/M4 precedent)
//   - mobile: postiz MobileTopBar + BottomSheets → a compact top bar with an
//     Edit/Preview tab toggle; the modal is full-screen on phones

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import dayjs, { type Dayjs } from 'dayjs';
import useSWR from 'swr';
import { api, type Connection, type PostCard, type AiContentMap } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import {
  PLATFORMS,
  platformIcon,
  platformName,
} from '@/lib/platforms';
import { PlatformIcon, isBrandMark } from '@/components/PlatformIcon';
import { Input } from '@/components/ui/input';
import { CrossIcon } from '@/components/ui/icons';
import { Editor } from './editor';
import { MediaStrip } from './media.strip';
import type { CharIntegration } from './information.component';
import {
  ShowAllProviders,
} from './previews/show.all.providers';
import type { ComposerIntegration } from './previews/integration.context';
import { AiContentDialog } from './ai-content-dialog';
import { ScheduleDialog } from './schedule-dialog';
import {
  VerticalStackPreview,
  type PerPlatformContent,
} from './vertical-stack-preview';
import { stripHtmlValidation } from '@/lib/strip-html.validation';

// postiz makeId (libraries/nestjs-libraries/src/services/make.is.ts) — the
// publish requestId idempotency key
const makeId = (length: number) => {
  let text = '';
  const possible =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  for (let i = 0; i < length; i += 1) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
};

// minimum loader display so a fast local publish still shows the
// "Publishing your post…" overlay instead of flashing off instantly
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// postiz postValues (add.edit.modal.tsx): a plain-text card description is
// split into paragraphs so the editor loads it as tiptap content
const toHtml = (content: string) =>
  /<p[\s>]/i.test(content)
    ? content
    : content
        .split('\n')
        .map((line: string) => `<p>${line}</p>`)
        .join('');

// datetime-local inputs take LOCAL time — the postiz DatePicker keeps the
// user's zone, so the ISO → input conversion goes through dayjs
const toLocalInput = (v?: string | null, d?: Dayjs) =>
  v || d ? dayjs(v || d).format('YYYY-MM-DDTHH:mm') : '';

export interface ComposerModalProps {
  open: boolean;
  onClose: () => void;
  /** After a successful publish this receives the new post id. The caller
   *  decides the destination: the calendar / compose views open the shared
   *  PostDrawer (usePostDrawer().openPost) and refresh their list; the
   *  PostDrawer's own edit copy just mutates the open drawer. The composer
   *  itself no longer navigates. */
  onPublished?: (postId: string) => void;
  /** true when this composer is mounted INSIDE the PostDrawer (editing a
   *  queued post's card). On publish it must NOT open a new drawer or call
   *  onClose — onPublished (the drawer's mutate) handles cleanup. */
  embeddedInDrawer?: boolean;
  /** editing an existing PostCard (a scheduled post of it) — reused, not recreated */
  postCard?: PostCard;
  /** the platforms of the post being edited (target platforms) */
  initialPlatforms?: string[];
  /** the scheduled time of the post being edited */
  scheduledAt?: string | null;
  /** preselected date (the calendar "+" affordance) */
  date?: Dayjs;
  /** 'modal' overlays the app; 'page' renders inline (the /compose route) */
  variant?: 'modal' | 'page';
}

const FieldLabel = ({ children }: { children: ReactNode }) => (
  <div className="text-[13px] font-[500] text-newTextColor">{children}</div>
);

// Publish loader overlay — a conic-gradient ring (standard CSS loader
// template) + the platforms being published + a shimmer bar. Shown while the
// create+publish API calls are in flight, before the PostDrawer opens.
const PublishLoader: React.FC<{
  count: number;
  platforms: ComposerIntegration[];
}> = ({ count, platforms }) => (
  <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 backdrop-blur-sm">
    <style>{`@keyframes naPublishSpin{to{transform:rotate(360deg)}}@keyframes naPublishShimmer{0%{transform:translateX(-120%)}100%{transform:translateX(320%)}}`}</style>
    <div className="flex w-[340px] max-w-[92vw] flex-col items-center gap-[18px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[28px] shadow-2xl">
      <div
        className="relative grid place-items-center"
        style={{ width: 76, height: 76 }}
      >
        <div
          style={{
            width: 76,
            height: 76,
            borderRadius: '50%',
            background:
              'conic-gradient(from 0deg, transparent 0deg, #612BD3 270deg, #D82D7E 360deg)',
            WebkitMask:
              'radial-gradient(farthest-side, transparent calc(100% - 6px), #000 calc(100% - 6px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 6px), #000 calc(100% - 6px))',
            animation: 'naPublishSpin 0.9s linear infinite',
          }}
        />
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          className="absolute text-btnPrimary"
        >
          <path
            d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="text-center">
        <p className="text-[15px] font-[600] text-newTextColor">
          Publishing your post…
        </p>
        <p className="mt-[4px] text-[12px] text-textItemBlur">
          Sending to {count} platform{count === 1 ? '' : 's'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-[6px]">
        {platforms.slice(0, 8).map((p) => (
          <PlatformIcon
            key={p.id}
            identifier={p.identifier}
            size={22}
            className="rounded-[5px]"
            iconClassName="rounded-[5px]"
          />
        ))}
        {platforms.length > 8 && (
          <span className="text-[11px] text-textItemBlur">
            +{platforms.length - 8}
          </span>
        )}
      </div>
      <div className="relative h-[4px] w-full overflow-hidden rounded-full bg-newColColor">
        <div
          className="absolute inset-y-0 w-[40%] rounded-full bg-gradient-to-r from-[#612BD3] to-[#D82D7E]"
          style={{ animation: 'naPublishShimmer 1.4s ease-in-out infinite' }}
        />
      </div>
    </div>
  </div>
);

export const ComposerModal: React.FC<ComposerModalProps> = (props) => {
  const {
    open,
    onClose,
    onPublished,
    embeddedInDrawer,
    postCard,
    initialPlatforms,
    scheduledAt,
    date,
    variant = 'modal',
  } = props;

  const token = getTokenCookie();

  // ---- composer state (the postiz launch store, as React state) -----------
  const [title, setTitle] = useState(postCard?.title || '');
  const [summary, setSummary] = useState(postCard?.summary || '');
  const [description, setDescription] = useState(postCard?.description || '');
  // the post's media (old cards: imageUrl was the single-item field — fold
  // it into the strip so legacy covers keep showing; mediaUrls is the array
  // the publish worker sends to every platform adapter)
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  // selected connection ids
  const [selected, setSelected] = useState<string[]>([]);
  // the preview in view ('global' or a connection id)
  const [current, setCurrent] = useState('global');
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ---- publish flow state (Dialog #1 → vertical stack → Dialog #2) --------

  // The PostCard id once it's been created/updated (the dialogs need it to
  // call generate-ai-content). Null until validation passes + the card is
  // saved.
  const [flowPostCardId, setFlowPostCardId] = useState<string | null>(null);
  // Dialog #1 (AI per-platform vs same content) visibility.
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  // Per-platform AI content, keyed by ComposerIntegration.id. Populated by
  // Dialog #1's 'ai' choice. When non-empty, the preview switches from the
  // old morphing card to the vertical stack.
  const [aiContent, setAiContent] = useState<
    Record<string, PerPlatformContent>
  >({});
  // Dialog #2 (scheduling) visibility.
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);

  // reset when the modal (re)opens with another card
  useEffect(() => {
    if (!open) return;
    setTitle(postCard?.title || '');
    setSummary(postCard?.summary || '');
    setDescription(toHtml(postCard?.description || ''));
    setMediaUrls(
      Array.from(
        new Set(
          [postCard?.imageUrl || '', ...(postCard?.mediaUrls || [])].filter(
            Boolean
          )
        )
      )
    );
    setSelected([]);
    setCurrent('global');
    setMobileTab('edit');
    setError(null);
    // reset the publish flow (Dialog #1 / vertical stack / Dialog #2)
    setFlowPostCardId(null);
    setAiDialogOpen(false);
    setAiContent({});
    setScheduleDialogOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ---- connected platforms (ONLY the 10, one X row) ----------------------
  const { data: connections, isLoading: connectionsLoading } = useSWR(
    token && open ? ['composer-connections', token] : null,
    () => api.connections.list(token!),
    { revalidateOnFocus: false }
  );

  // the M3 calendar mapping: the 10 platform ids, X merged to one
  // TWITTER_COOKIE-preferred row; a row keeps its own real platform id for
  // the publish call
  const platformRows = useMemo(() => {
    const byDisplay = new Map<string, Connection>();
    for (const c of connections || []) {
      if (!PLATFORMS.some((p) => p.id === c.platform)) continue;
      if (c.platformUsername === null) continue; // not usable yet
      const key = c.platform === 'TWITTER' ? 'TWITTER_COOKIE' : c.platform;
      const prev = byDisplay.get(key);
      if (!prev || prev.platform !== 'TWITTER_COOKIE') {
        byDisplay.set(key, c);
      }
    }
    return Array.from(byDisplay.values());
  }, [connections]);

  const integrations: ComposerIntegration[] = useMemo(
    () =>
      platformRows.map((c) => ({
        id: c.id,
        name: platformName(c.platform),
        identifier: platformIcon(c.platform),
        picture: '', // NetAmplify connections have no account avatar
        display: c.platformUsername ? `@${c.platformUsername}` : undefined,
      })),
    [platformRows]
  );

  // editing preselects the post's platforms
  useEffect(() => {
    if (!open || !initialPlatforms?.length || !platformRows.length) return;
    setSelected((prev) => {
      if (prev.length) return prev;
      const ids = platformRows
        .filter((c) => initialPlatforms.includes(c.platform))
        .map((c) => c.id);
      if (ids.length) setCurrent(ids[0]);
      return ids;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, platformRows]);

  // connection id → char limit (backend PLATFORM_CONFIG, lib/platforms.ts)
  const chars = useMemo(
    () =>
      Object.fromEntries(
        platformRows.map((c) => {
          const info = PLATFORMS.find((p) => p.id === c.platform);
          return [c.id, info?.charLimit || 0];
        })
      ) as Record<string, number>,
    [platformRows]
  );

  const selectedIntegrations = useMemo(
    () => integrations.filter((p) => selected.includes(p.id)),
    [integrations, selected]
  );

  const toggleIntegration = useCallback((id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
    setCurrent(id);
    setError(null);
  }, []);

  // ---- preview value (title + description + media) ------------------------
  const media = useMemo(
    () => mediaUrls.map((path, i) => ({ path, id: `${path}-${i}` })),
    [mediaUrls]
  );

  const value = useMemo(
    () => [
      {
        id: 'global',
        content: title
          ? `<p><strong>${title}</strong></p>${description || ''}`
          : description || '',
        image: media,
      },
    ],
    [title, description, media]
  );

  const descriptionText = useMemo(
    () => stripHtmlValidation('normal', description || '', true),
    [description]
  );

  const isPicture = media.length > 0;

  // ---- media upload (single-file passthrough to the api) ------------------
  const uploadFile = useCallback(
    async (file: File) => {
      if (!token) throw new Error('Not authenticated');
      return api.upload.uploadFile(token, file);
    },
    [token]
  );

  // ---- publish flow -------------------------------------------------------
  //
  // The publish button no longer fans out immediately. The new flow is:
  //   1. validate()
  //   2. save the PostCard (create or update) — the AI endpoints need its id
  //   3. open Dialog #1 (AI per-platform vs same content)
  //   4. Dialog #1 'ai'  → generate-ai-content → fill the vertical stack
  //      Dialog #1 'same' → skip AI, keep the shared content
  //   5. user reviews/edits the vertical stack (or skips straight through)
  //   6. open Dialog #2 (AI time / Schedule yourself / Publish now)
  //   7. fan out the publish with per-platform aiContent overrides
  //
  // The old "Publish Now" + "Schedule" buttons both START this flow; the
  // actual now-vs-schedule decision now lives in Dialog #2.

  const validatePublish = useCallback(
    (): string | null => {
      if (!title.trim()) return 'Title is required';
      if (title.length > 120) return 'Title must be ≤120 chars';
      if (!summary.trim()) return 'Summary is required';
      if (summary.length > 200) return 'Summary must be ≤200 chars';
      if (!descriptionText.trim() && !isPicture)
        return 'Description is required';
      if (descriptionText.length > 5000)
        return 'Description must be ≤5000 chars';
      if (!selected.length)
        return 'Check the circles above — pick at least one platform';
      return null;
    },
    [title, summary, descriptionText, isPicture, selected]
  );

  /** Save the PostCard (create or update) + open Dialog #1. */
  const startPublish = useCallback(
    async () => {
      const validationError = validatePublish();
      if (validationError) {
        setError(validationError);
        return;
      }
      if (!token) return;

      setLoading(true);
      setError(null);
      try {
        const data = {
          title: title.trim(),
          summary: summary.trim(),
          description:
            description || `<p>${descriptionText.replace(/\n/g, '</p><p>')}</p>`,
          ...(mediaUrls[0] ? { imageUrl: mediaUrls[0] } : {}),
          mediaUrls,
        };

        let cardId = postCard?.id;
        if (cardId) {
          await api.postcards.update(token, cardId, data);
        } else {
          const card = await api.postcards.create(
            token,
            data as Parameters<typeof api.postcards.create>[1]
          );
          cardId = card.id;
        }

        setFlowPostCardId(cardId);
        setAiDialogOpen(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save post');
      } finally {
        setLoading(false);
      }
    },
    [
      token,
      validatePublish,
      title,
      summary,
      description,
      descriptionText,
      mediaUrls,
      postCard,
    ]
  );

  /** Dialog #1 chose AI per-platform: content map is in, show the vertical
   *  stack (the user reviews/edits there), then open Dialog #2. */
  const handleAiChoice = useCallback(
    (choice: 'ai' | 'same', content: AiContentMap | null) => {
      setAiDialogOpen(false);
      if (choice === 'ai' && content) {
        // Map the AI content (keyed by platform enum) onto the selected
        // integrations (keyed by connection id). The vertical stack is keyed
        // by integration id so each card edits its own copy.
        const next: Record<string, PerPlatformContent> = {};
        for (const integ of selectedIntegrations) {
          const platformEnum = platformRows.find(
            (c) => c.id === integ.id,
          )?.platform;
          if (!platformEnum) continue;
          const c = content[platformEnum];
          if (c) next[integ.id] = { title: c.title, body: c.body, tags: c.tags };
        }
        setAiContent(next);
        // The preview now shows the vertical stack. Switch to the preview tab
        // on mobile so the user sees the AI cards.
        setMobileTab('preview');
      }
      // Either way, proceed to Dialog #2 (scheduling).
      setScheduleDialogOpen(true);
    },
    [selectedIntegrations, platformRows],
  );

  /** Dialog #2 confirmed: fan out the publish with per-platform aiContent. */
  const handleScheduleConfirm = useCallback(
    async (mode: 'manual' | 'now', scheduledAt?: string) => {
      if (!token || !flowPostCardId) return;
      setScheduleDialogOpen(false);
      setLoading(true);
      setError(null);
      try {
        const platforms = platformRows
          .filter((c) => selected.includes(c.id))
          .map((c) => {
            const integId = c.id;
            const ai = aiContent[integId];
            return {
              platform: c.platform,
              // Only attach aiContent when the user chose AI per-platform +
              // this platform got a generated copy. The worker uses it to
              // override the shared title + description for this target.
              ...(ai && ai.body.trim()
                ? {
                    aiContent: {
                      ...(ai.title.trim() ? { title: ai.title } : {}),
                      body: ai.body,
                      ...(ai.tags.length ? { tags: ai.tags } : {}),
                    },
                  }
                : {}),
            };
          });

        const [published] = await Promise.all([
          api.publish.publish(
            token,
            flowPostCardId,
            platforms,
            makeId(32),
            scheduledAt,
          ),
          sleep(900),
        ]);

        onPublished?.(published.post.id);
        if (!embeddedInDrawer) {
          onClose();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Publish failed');
      } finally {
        setLoading(false);
      }
    },
    [
      token,
      flowPostCardId,
      platformRows,
      selected,
      aiContent,
      onPublished,
      onClose,
      embeddedInDrawer,
    ]
  );

  // keep the old publish() name as an alias so the buttons below stay simple
  const publish = startPublish;

  // ---- close guards (postiz askClose → confirm) ----------------------------
  const askClose = useCallback(() => {
    if (
      (title || summary || description || mediaUrls.length || selected.length) &&
      !window.confirm(
        'Are you sure you want to close this modal? (all data will be lost)'
      )
    ) {
      return;
    }
    onClose();
  }, [title, summary, description, mediaUrls, selected, onClose]);

  // Escape closes (the M4 drawer pattern)
  useEffect(() => {
    if (!open || variant === 'page') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        askClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, askClose, variant]);

  // scroll lock while the modal overlays the app (M4 drawer pattern)
  useEffect(() => {
    if (!open || variant === 'page') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, variant]);

  const hasContent = !!(
    title ||
    summary ||
    descriptionText ||
    mediaUrls.length ||
    selected.length
  );

  const charIntegrations: CharIntegration[] = selectedIntegrations.map(
    (p) => ({ id: p.id, name: p.name, identifier: p.identifier })
  );

  // The platform ENUM values for the selected connections (in the same order
  // as selectedIntegrations) — passed to the AI endpoints.
  const selectedPlatformEnums = useMemo(
    () =>
      platformRows
        .filter((c) => selected.includes(c.id))
        .map((c) => c.platform),
    [platformRows, selected],
  );

  const content = (
    <div
      className={clsx(
        'w-full h-full flex-1 mobile:min-h-full flex relative',
        variant === 'modal' ? 'p-[40px] mobile:p-0' : ''
      )}
    >
      <div
        className={clsx(
          'flex flex-1 min-w-0 bg-newBgColorInner rounded-[20px] mobile:rounded-none flex-col',
          variant === 'page' && 'rounded-none'
        )}
        role="dialog"
        aria-modal={variant === 'modal'}
        aria-label={postCard ? 'Edit post' : 'Create post'}
      >
        {/* mobile top bar (postiz MobileTopBar, reduced) */}
        <div className="hidden mobile:flex items-center gap-[8px] px-[12px] h-[48px] border-b border-newBorder">
          <button
            type="button"
            onClick={askClose}
            aria-label="Close composer"
            className="flex w-[36px] h-[36px] items-center justify-center rounded-[8px] text-textItemBlur hover:text-newTextColor"
          >
            <CrossIcon size={16} />
          </button>
          <div className="flex flex-1 justify-center gap-[4px]">
            {(['edit', 'preview'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMobileTab(tab)}
                className={clsx(
                  'px-[12px] h-[32px] rounded-[8px] text-[13px] font-[600] capitalize',
                  mobileTab === tab
                    ? 'bg-btnPrimary text-white'
                    : 'bg-btnSimple text-textItemBlur'
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 flex mobile:contents">
          {/* -------- left column: the editor (postiz #social-content) --- */}
          <div
            className={clsx(
              'flex flex-col flex-1 min-w-0 border-e border-newBorder mobile:border-e-0',
              mobileTab === 'preview' && 'mobile:hidden'
            )}
          >
            <div className="bg-newBgColor h-[65px] rounded-s-[20px] !rounded-b-[0] mobile:hidden flex items-center gap-[12px] px-[20px] text-[20px] font-[600]">
              {postCard ? 'Edit Post' : 'Create Post'}
            </div>
            <div
              id="social-content"
              className="gap-[24px] mobile:gap-[16px] flex flex-col pe-[8px] pt-[20px] ps-[20px] mobile:px-[16px] mobile:pt-[12px] flex-1 overflow-x-hidden overflow-y-scroll mobile:overflow-y-visible scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner"
            >
              {/* platform picker (picks.socials.component.tsx) */}
              <div className="flex w-full">
                <div className="flex flex-1">
                  {connectionsLoading ? (
                    <div className="flex gap-[12px]">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <div
                          key={i}
                          className="w-[42px] h-[42px] rounded-full bg-newSettings animate-pulse"
                        />
                      ))}
                    </div>
                  ) : !integrations.length ? (
                    <div className="text-[13px] text-textItemBlur">
                      No connected platform — connect one to publish.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-[12px] flex-1">
                      {integrations.map((integration) => {
                        const isSelected = selected.includes(integration.id);
                        return (
                          <div
                            key={integration.id}
                            className="flex gap-[8px] items-center"
                            title={integration.name}
                          >
                            <div
                              onClick={() =>
                                toggleIntegration(integration.id)
                              }
                              className={clsx(
                                'cursor-pointer border-[2px] relative rounded-full flex justify-center items-center bg-fifth filter transition-all duration-500',
                                isSelected
                                  ? 'border-[#622FF6]'
                                  : 'border-transparent',
                                !isBrandMark(integration.identifier) &&
                                  !isSelected &&
                                  'grayscale'
                              )}
                            >
                              <PlatformIcon
                                identifier={integration.identifier}
                                size={42}
                                iconClassName={clsx(
                                  'rounded-full transition-all min-w-[42px] min-h-[42px]',
                                  isSelected ? 'border-[1.5px] border-[#000]' : 'border-transparent'
                                )}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* PostCard fields */}
              <div className="flex flex-1 gap-[16px] flex-col">
                <Input
                  label="Title"
                  value={title}
                  maxLength={120}
                  placeholder="PostCard title (shown on the calendar)"
                  onChange={(e) => setTitle(e.target.value)}
                />
                <Input
                  label="Summary"
                  value={summary}
                  maxLength={200}
                  placeholder="One-line summary"
                  onChange={(e) => setSummary(e.target.value)}
                />

                <div className="flex flex-col gap-[4px]">
                  <FieldLabel>Description</FieldLabel>
                  <Editor
                    active
                    value={description}
                    onChange={setDescription}
                    autoFocus
                    chars={chars}
                    isPicture={isPicture}
                    selectedIntegrations={charIntegrations}
                    current={current}
                  />
                </div>

                {/* media strip (postflare pattern: upload / drop / paste,
                    thumbnails with remove + reorder, images AND videos) */}
                <MediaStrip
                  mediaUrls={mediaUrls}
                  onChange={setMediaUrls}
                  uploadFile={uploadFile}
                  disabled={loading}
                />

                {/* inline error banner (postiz toaster → inline, M3 precedent) */}
                {error && (
                  <div
                    role="alert"
                    className="text-[13px] text-[#FF3F3F] border border-[#FF3F3F]/40 rounded-[8px] px-[12px] py-[8px]"
                  >
                    {error}
                  </div>
                )}
                <div className="pb-[16px] mobile:pb-[32px]" />
              </div>
            </div>
          </div>

          {/* -------- right column: the preview (postiz w-[580px]) ------- */}
          <div
            className={clsx(
              'w-[580px] tablet:w-[440px] mobile:!w-full flex flex-col mobile:flex-1',
              mobileTab === 'edit' && 'mobile:hidden'
            )}
          >
            <div className="bg-newBgColor h-[65px] rounded-e-[20px] !rounded-b-[0] mobile:hidden flex items-center px-[20px] text-[20px] font-[600]">
              <div className="flex-1">Post Preview</div>
              <div className="cursor-pointer mobile:hidden">
                <CrossIcon onClick={askClose} className="text-[#A3A3A3]" />
              </div>
            </div>
            <div className="flex-1 relative">
              <div className="absolute mobile:static top-0 p-[20px] pe-[8px] mobile:p-[16px] left-0 w-full h-full mobile:h-auto overflow-x-hidden overflow-y-scroll mobile:overflow-y-visible scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner">
                {/* When AI per-platform content exists, switch from the
                    morphing single-card preview to the vertical stack of N
                    editable cards (one per selected platform). Otherwise keep
                    the original live preview tied to the editor. */}
                {Object.keys(aiContent).length > 0 ? (
                  <VerticalStackPreview
                    platforms={selectedIntegrations}
                    chars={chars}
                    title={title}
                    media={media}
                    content={aiContent}
                    onTitleChange={(id, t) =>
                      setAiContent((prev) => ({
                        ...prev,
                        [id]: {
                          ...(prev[id] || { title: '', body: '', tags: [] }),
                          title: t,
                        },
                      }))
                    }
                    onBodyChange={(id, body) =>
                      setAiContent((prev) => ({
                        ...prev,
                        [id]: {
                          ...(prev[id] || { title: '', body: '', tags: [] }),
                          body,
                        },
                      }))
                    }
                    onTagsChange={(id, tags) =>
                      setAiContent((prev) => ({
                        ...prev,
                        [id]: {
                          ...(prev[id] || { title: '', body: '', tags: [] }),
                          tags,
                        },
                      }))
                    }
                  />
                ) : (
                  <ShowAllProviders
                    selectedIntegrations={selectedIntegrations}
                    current={current}
                    setCurrent={setCurrent}
                    chars={chars}
                    title={title}
                    value={value}
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* -------- bottom action bar (postiz h-[84px]) ----------------- */}
        <div className="select-none h-[84px] py-[20px] border-t border-newBorder flex items-center mobile:h-auto mobile:min-h-[76px] mobile:py-[12px] mobile:px-[16px]">
          <div className="flex-1 flex ps-[20px] mobile:ps-0 gap-[8px] items-center flex-wrap">
            {/* The publish flow is now: PUBLISH → Dialog #1 (AI per-platform)
                → vertical stack review → Dialog #2 (AI time / schedule / now)
                → fan out. The old inline datetime-local moved into Dialog #2. */}
            <div className="text-[13px] text-textItemBlur mobile:hidden">
              {selected.length
                ? `Publishing to ${selected.length} platform${selected.length === 1 ? '' : 's'}`
                : 'Pick at least one platform'}
            </div>
          </div>
          <div className="pe-[20px] mobile:pe-0 flex items-center justify-end gap-[8px] flex-wrap">
            <button
              disabled={loading || connectionsLoading || selected.length === 0}
              onClick={() => publish()}
              className="text-white text-[15px] font-[600] min-w-[160px] disabled:cursor-not-allowed disabled:opacity-50 outline-none gap-[8px] flex justify-center items-center h-[44px] rounded-[10px] bg-[#D82D7E] px-[20px] cursor-pointer focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
            >
              {loading ? (
                <div className="animate-spin h-[20px] w-[20px] border-4 border-white border-t-transparent rounded-full" />
              ) : (
                'Publish'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (variant === 'page') {
    return (
      <>
        {content}
        {flowPostCardId && (
          <>
            <AiContentDialog
              open={aiDialogOpen}
              token={token!}
              postCardId={flowPostCardId}
              platforms={selectedIntegrations}
              platformEnums={selectedPlatformEnums}
              onClose={() => setAiDialogOpen(false)}
              onChoose={handleAiChoice}
            />
            <ScheduleDialog
              open={scheduleDialogOpen}
              platforms={selectedIntegrations}
              platformEnums={selectedPlatformEnums}
              onClose={() => setScheduleDialogOpen(false)}
              onConfirm={handleScheduleConfirm}
            />
          </>
        )}
        {loading && (
          <PublishLoader
            count={selected.length}
            platforms={selectedIntegrations}
          />
        )}
      </>
    );
  }

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[300] flex animate-fadeIn">
      {/* backdrop (postiz bg-popup) */}
      <div className="absolute inset-0 bg-popup" onClick={askClose} aria-hidden />
      <div className="relative flex-1 min-w-0 flex flex-col text-newTextColor overflow-y-auto">
        {content}
      </div>
      {flowPostCardId && (
        <>
          <AiContentDialog
            open={aiDialogOpen}
            token={token!}
            postCardId={flowPostCardId}
            platforms={selectedIntegrations}
            platformEnums={selectedPlatformEnums}
            onClose={() => setAiDialogOpen(false)}
            onChoose={handleAiChoice}
          />
          <ScheduleDialog
            open={scheduleDialogOpen}
            platforms={selectedIntegrations}
            platformEnums={selectedPlatformEnums}
            onClose={() => setScheduleDialogOpen(false)}
            onConfirm={handleScheduleConfirm}
          />
        </>
      )}
      {loading && (
        <PublishLoader
          count={selected.length}
          platforms={selectedIntegrations}
        />
      )}
    </div>,
    document.body
  );
};

export default ComposerModal;
