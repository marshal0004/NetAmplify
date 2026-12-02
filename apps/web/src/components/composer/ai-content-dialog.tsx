'use client';

// NetAmplify Web — AiContentDialog (Dialog #1 in the publish flow).
//
// Opens when the user clicks PUBLISH (after validation). Asks the one
// question that decides the rest of the flow:
//
//   "Do you want AI to generate different details for each platform,
//    or use the same content for all platforms?"
//
//   Option A — "Generate unique content per platform with AI"  (recommended)
//              → calls api.postcards.generateAiContent, the vertical-stack
//                preview fills with per-platform cards, then Dialog #2 opens.
//   Option B — "Use the same content for all platforms"
//              → skips AI entirely; the preview keeps the shared
//                Title/Summary/Description; Dialog #2 opens immediately.
//
// The dialog is a centered modal (createPortal → document.body) with a
// backdrop. While Option A is generating, an inline loading state shows
// the platforms being written for + a shimmer, mirroring the publish loader
// pattern in composer-modal.tsx.

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { api, type AiContentMap } from '@/lib/api';
import { PlatformIcon } from '@/components/PlatformIcon';
import { CrossIcon, SparkleIcon } from '@/components/ui/icons';
import type { ComposerIntegration } from './previews/integration.context';

export interface AiContentDialogProps {
  open: boolean;
  token: string;
  /** The PostCard id (created/updated before this dialog opens). */
  postCardId: string;
  /** The platforms the user selected — drives Option A's API call + the
   *  platform chips shown while generating. */
  platforms: ComposerIntegration[];
  /** Platform enum values, in the same order as `platforms`. */
  platformEnums: string[];
  onClose: () => void;
  /**
   * Called with the chosen option:
   *   - 'ai'      → the generated per-platform content map (Option A)
   *   - 'same'    → null (Option B — use the shared content as-is)
   * The composer then proceeds to the vertical-stack review + Dialog #2.
   */
  onChoose: (choice: 'ai' | 'same', content: AiContentMap | null) => void;
}

export const AiContentDialog: React.FC<AiContentDialogProps> = ({
  open,
  token,
  postCardId,
  platforms,
  platformEnums,
  onClose,
  onChoose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAi = async () => {
    setLoading(true);
    setError(null);
    try {
      const { content } = await api.postcards.generateAiContent(
        token,
        postCardId,
        platformEnums,
      );
      onChoose('ai', content);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'AI generation failed. Try again or use the same content for all platforms.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSame = () => {
    onChoose('same', null);
  };

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn p-[16px]">
      <div className="w-full max-w-[480px] rounded-[16px] border border-newTableBorder bg-newBgColorInner shadow-2xl overflow-hidden">
        {/* header */}
        <div className="flex items-center justify-between px-[24px] py-[18px] border-b border-newBorder">
          <div className="flex items-center gap-[10px]">
            <SparkleIcon className="text-[#612BD3]" size={20} />
            <h2 className="text-[16px] font-[600] text-newTextColor">
              Publish to {platforms.length} platform{platforms.length === 1 ? '' : 's'}
            </h2>
          </div>
          {!loading && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex w-[32px] h-[32px] items-center justify-center rounded-[8px] text-textItemBlur hover:text-newTextColor hover:bg-newColColor"
            >
              <CrossIcon size={16} />
            </button>
          )}
        </div>

        {/* body */}
        <div className="px-[24px] py-[20px] flex flex-col gap-[14px]">
          <p className="text-[14px] text-textItemBlur leading-[1.5]">
            Do you want AI to generate different details for each platform, or
            use the same content for all platforms?
          </p>

          {/* platform chips */}
          <div className="flex flex-wrap gap-[6px]">
            {platforms.map((p) => (
              <PlatformIcon
                key={p.id}
                identifier={p.identifier}
                size={26}
                className="rounded-[6px]"
                iconClassName="min-w-[26px] min-h-[26px] rounded-[6px]"
              />
            ))}
          </div>

          {error && (
            <div
              role="alert"
              className="text-[13px] text-[#FF3F3F] border border-[#FF3F3F]/40 rounded-[8px] px-[12px] py-[8px]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center gap-[14px] py-[16px]">
              <style>{`@keyframes naAiSpin{to{transform:rotate(360deg)}}`}</style>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  background:
                    'conic-gradient(from 0deg, transparent 0deg, #612BD3 270deg, #D82D7E 360deg)',
                  WebkitMask:
                    'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px))',
                  mask: 'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px))',
                  animation: 'naAiSpin 0.9s linear infinite',
                }}
              />
              <div className="text-center">
                <p className="text-[14px] font-[600] text-newTextColor">
                  Writing unique copy for each platform…
                </p>
                <p className="mt-[3px] text-[12px] text-textItemBlur">
                  Analyzing your image + tailoring tone per platform
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-[10px]">
              {/* Option A — AI per-platform (recommended) */}
              <button
                type="button"
                onClick={handleAi}
                className="text-left rounded-[12px] border-2 border-[#622FF6] bg-[#622FF6]/5 p-[16px] hover:bg-[#622FF6]/10 transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-[12px]">
                  <div className="flex w-[36px] h-[36px] shrink-0 items-center justify-center rounded-[8px] bg-[#612BD3] text-white">
                    <SparkleIcon size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-[8px]">
                      <span className="text-[14px] font-[600] text-newTextColor">
                        Generate unique content per platform with AI
                      </span>
                      <span className="text-[10px] font-[700] uppercase tracking-wide text-white bg-[#D82D7E] rounded-full px-[7px] py-[2px]">
                        Recommended
                      </span>
                    </div>
                    <p className="mt-[4px] text-[12px] text-textItemBlur leading-[1.45]">
                      AI analyzes your image + description, then writes a
                      tailored post for each platform (X, LinkedIn, Instagram…)
                      with platform-specific length, tone and hashtags.
                    </p>
                  </div>
                </div>
              </button>

              {/* Option B — same content */}
              <button
                type="button"
                onClick={handleSame}
                className="text-left rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px] hover:border-[#A3A3A3] transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-[12px]">
                  <div className="flex w-[36px] h-[36px] shrink-0 items-center justify-center rounded-[8px] bg-newColColor text-textItemBlur">
                    <PlatformIcon identifier="linkedin" size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-[14px] font-[600] text-newTextColor">
                      Use the same content for all platforms
                    </span>
                    <p className="mt-[4px] text-[12px] text-textItemBlur leading-[1.45]">
                      Publish your shared Title + Description to every platform.
                      Faster, but every post looks identical.
                    </p>
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default AiContentDialog;
