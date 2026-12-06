'use client';

// NetAmplify Web — VerticalStackPreview (the composer rework's new preview).
//
// Replaces the old "one morphing card" preview (show.all.providers.tsx) in the
// AI flow. After Dialog #1 generates per-platform content, the right panel
// re-renders as N cards stacked vertically — one per selected platform — each
// showing that platform's native styling with its OWN AI-written body + tags,
// and each EDITABLE so the user can tweak the copy before publishing.
//
// Each card is a thin wrapper that:
//   1. Renders the platform's native preview component (the existing
//      LinkedinPreview / FacebookPreview / InstagramPreview / etc.) so the
//      visual stays authentic — by overriding the IntegrationContext value
//      with THIS platform's AI body, the native card shows the AI copy.
//   2. Renders an editable <textarea> below the card so the user can revise
//      the body, + a tags input, which propagate back up via onContentChange.
//
// The whole list is scrollable vertically (the parent container already
// provides the scroll). If 8 platforms are selected, 8 cards stack + scroll.

import React, { useMemo } from 'react';
import clsx from 'clsx';
import { PlatformIcon } from '@/components/PlatformIcon';
import {
  IntegrationContext,
  type ComposerIntegration,
} from './previews/integration.context';
import { Providers } from './previews/show.all.providers';
import { GeneralPreviewComponent } from './previews/general.preview';
import type { FC } from 'react';

/** One platform's AI content, editable by the user. */
export interface PerPlatformContent {
  /** Platform-specific headline ("" = the shared PostCard title is used). */
  title: string;
  body: string;
  tags: string[];
}

export interface VerticalStackPreviewProps {
  /** The selected platforms, in stack order. */
  platforms: ComposerIntegration[];
  /** connection id → char limit (lib/platforms.ts PLATFORMS values). */
  chars: Record<string, number>;
  /** The shared PostCard title (fallback when a platform title is empty). */
  title: string;
  /** The shared media (rendered inside each native card). */
  media: Array<{ path: string; id: string }>;
  /** Per-platform AI content, keyed by ComposerIntegration.id. */
  content: Record<string, PerPlatformContent>;
  /** Update one platform's title. */
  onTitleChange: (integrationId: string, title: string) => void;
  /** Update one platform's body. */
  onBodyChange: (integrationId: string, body: string) => void;
  /** Update one platform's tags (comma-separated input → array). */
  onTagsChange: (integrationId: string, tags: string[]) => void;
}

type PreviewComponent = FC<{ maximumCharacters?: number }>;

const Empty: FC = () => null;

export const VerticalStackPreview: React.FC<VerticalStackPreviewProps> = ({
  platforms,
  chars,
  title,
  media,
  content,
  onTitleChange,
  onBodyChange,
  onTagsChange,
}) => {
  return (
    <div className="w-full flex flex-col gap-[16px]">
      {platforms.map((integration) => {
        const item = content[integration.id];
        if (!item) return null;
        return (
          <StackCard
            key={integration.id}
            integration={integration}
            charLimit={chars[integration.id] || 0}
            title={title}
            media={media}
            aiTitle={item.title}
            body={item.body}
            tags={item.tags}
            onTitleChange={(t) => onTitleChange(integration.id, t)}
            onBodyChange={(b) => onBodyChange(integration.id, b)}
            onTagsChange={(t) => onTagsChange(integration.id, t)}
          />
        );
      })}
    </div>
  );
};

// ---------------------------------------------------------------------------
// One card: native platform preview (read-only, AI body) + an editable panel
// ---------------------------------------------------------------------------

const StackCard: React.FC<{
  integration: ComposerIntegration;
  charLimit: number;
  title: string;
  media: Array<{ path: string; id: string }>;
  aiTitle: string;
  body: string;
  tags: string[];
  onTitleChange: (title: string) => void;
  onBodyChange: (body: string) => void;
  onTagsChange: (tags: string[]) => void;
}> = ({
  integration,
  charLimit,
  title,
  media,
  aiTitle,
  body,
  tags,
  onTitleChange,
  onBodyChange,
  onTagsChange,
}) => {
  // The platform-specific AI title wins; "" falls back to the shared
  // PostCard title (title-less platforms emit "" by prompt design).
  const effectiveTitle = aiTitle.trim() || title;
  // The native preview reads `value[].content` from IntegrationContext — wrap
  // the AI body in the same shape (a title-bold paragraph + the body) so the
  // existing LinkedinPreview/FacebookPreview/... render it unchanged.
  const value = useMemo(
    () => [
      {
        id: integration.id,
        content: effectiveTitle
          ? `<p><strong>${escapeHtml(effectiveTitle)}</strong></p><p>${escapeHtml(body)}</p>`
          : `<p>${escapeHtml(body)}</p>`,
        image: media,
      },
    ],
    [integration.id, effectiveTitle, body, media],
  );

  const { component: ProviderComponent } =
    Providers.find(
      (p) => p.identifier === integration.identifier,
    ) || { component: Empty as PreviewComponent };

  const overLimit = charLimit > 0 && body.length > charLimit;

  return (
    <div className="rounded-[12px] border border-borderPreview shadow-previewShadow overflow-hidden bg-newBgColorInner">
      {/* card header: platform mark + name + char counter */}
      <div className="flex items-center gap-[10px] px-[14px] py-[10px] border-b border-newTableBorder bg-newBgColor">
        <PlatformIcon
          identifier={integration.identifier}
          size={26}
          className="rounded-[6px]"
          iconClassName="min-w-[26px] min-h-[26px] rounded-[6px]"
        />
        <span className="text-[13px] font-[600] text-newTextColor flex-1">
          {integration.name}
        </span>
        {charLimit > 0 && (
          <span
            className={clsx(
              'text-[11px] tabular-nums',
              overLimit ? 'text-[#FF3F3F] font-[600]' : 'text-textItemBlur',
            )}
          >
            {body.length}/{charLimit}
          </span>
        )}
      </div>

      {/* native platform preview (read-only, shows the AI copy) */}
      <IntegrationContext.Provider
        value={{
          integration,
          allIntegrations: [integration],
          current: integration.id,
          title: effectiveTitle,
          value,
        }}
      >
        <div className="border-b border-newTableBorder">
          {body.trim() ? (
            <ProviderComponent maximumCharacters={charLimit || 100000000} />
          ) : (
            <div className="p-[15px] text-[13px] text-textItemBlur">
              AI did not generate content for this platform.
            </div>
          )}
        </div>
      </IntegrationContext.Provider>

      {/* editable panel: title input + body textarea + tags input */}
      <div className="p-[14px] flex flex-col gap-[10px]">
        <div className="flex flex-col gap-[4px]">
          <label className="text-[12px] font-[600] text-newTextColor">
            Title{' '}
            <span className="font-[400] text-textItemBlur">
              (leave empty to use the shared title)
            </span>
          </label>
          <input
            type="text"
            value={aiTitle}
            onChange={(e) => onTitleChange(e.target.value)}
            maxLength={100}
            placeholder={title || 'Shared post title…'}
            className="w-full min-h-[36px] px-[10px] py-[6px] rounded-[6px] border border-nxBorder bg-nxSurface2 text-[13px] text-newTextColor focus:outline-none focus:border-btnPrimary focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
          />
        </div>
        <label className="text-[12px] font-[600] text-newTextColor">
          Edit copy
        </label>
        <textarea
          value={body}
          onChange={(e) => onBodyChange(e.target.value)}
          rows={Math.min(8, Math.max(3, Math.ceil(body.length / 60)))}
          className="w-full px-[10px] py-[8px] rounded-[8px] border border-nxBorder bg-nxSurface2 text-[13px] text-newTextColor leading-[1.5] resize-y focus:outline-none focus:border-btnPrimary focus:shadow-[0_0_0_2px_var(--new-btn-primary)] scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner"
          placeholder="Tweak the AI copy for this platform…"
        />
        <div className="flex flex-col gap-[4px]">
          <label className="text-[12px] font-[600] text-newTextColor">
            Hashtags
          </label>
          <input
            type="text"
            value={tags.join(', ')}
            onChange={(e) =>
              onTagsChange(
                e.target.value
                  .split(',')
                  .map((t) => t.trim().replace(/^#/, ''))
                  .filter(Boolean),
              )
            }
            placeholder="webdev, buildinpublic"
            className="w-full min-h-[36px] px-[10px] py-[6px] rounded-[6px] border border-nxBorder bg-nxSurface2 text-[13px] text-newTextColor focus:outline-none focus:border-btnPrimary focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
          />
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-[4px] mt-[2px]">
              {tags.map((t, i) => (
                <span
                  key={`${t}-${i}`}
                  className="text-[11px] text-[#612BD3] bg-[#612BD3]/10 rounded-full px-[8px] py-[2px]"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');
}

export default VerticalStackPreview;
