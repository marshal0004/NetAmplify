'use client';

// NetAmplify Web — ScheduleDialog (Dialog #2 in the publish flow).
//
// Opens after the user has reviewed the per-platform (or shared) postcards in
// the vertical-stack preview. Offers three publishing options:
//
//   1. "Use AI-suggested scheduling time" → calls api.postcards.suggestSchedule,
//      autofills the datetime-local picker with Gemini's recommended time, and
//      shows the rationale. The user can still tweak it before confirming.
//   2. "Schedule yourself" → manual datetime-local picker; user picks the time.
//   3. "Publish now" → publish immediately, no scheduling.
//
// Returns the chosen mode + (when applicable) the ISO scheduledAt to the
// composer, which then fans out the publish call with per-platform aiContent.

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { api } from '@/lib/api';
import { PlatformIcon } from '@/components/PlatformIcon';
import { CrossIcon, SparkleIcon } from '@/components/ui/icons';
import type { ComposerIntegration } from './previews/integration.context';

type Mode = 'ai' | 'manual' | 'now';

export interface ScheduleDialogProps {
  open: boolean;
  token: string;
  postCardId: string;
  platforms: ComposerIntegration[];
  platformEnums: string[];
  /** The PostCard title — passed to suggestSchedule for context. */
  title: string;
  onClose: () => void;
  /** Called with the chosen mode + the ISO scheduledAt (undefined for 'now'). */
  onConfirm: (mode: Mode, scheduledAt?: string) => void;
}

// datetime-local inputs take LOCAL time — same conversion as the composer.
const toLocalInput = (v?: string | null) =>
  v ? dayjs(v).format('YYYY-MM-DDTHH:mm') : '';

export const ScheduleDialog: React.FC<ScheduleDialogProps> = ({
  open,
  token,
  postCardId,
  platforms,
  platformEnums,
  title,
  onClose,
  onConfirm,
}) => {
  const [mode, setMode] = useState<Mode>('now');
  const [manualTime, setManualTime] = useState('');
  const [aiTime, setAiTime] = useState('');
  const [aiRationale, setAiRationale] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset state every time the dialog opens fresh.
  useEffect(() => {
    if (!open) return;
    setMode('now');
    setManualTime('');
    setAiTime('');
    setAiRationale('');
    setAiLoading(false);
    setError(null);
  }, [open]);

  if (!open) return null;

  const requestAiTime = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const suggestion = await api.postcards.suggestSchedule(
        token,
        postCardId,
        platformEnums,
        title,
      );
      setAiTime(toLocalInput(suggestion.scheduledAt));
      setAiRationale(suggestion.rationale);
      setMode('ai');
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not get an AI suggestion. Pick a time manually or publish now.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  const canConfirm = () => {
    if (mode === 'now') return true;
    if (mode === 'manual') return !!manualTime;
    if (mode === 'ai') return !!aiTime;
    return false;
  };

  const handleConfirm = () => {
    if (mode === 'now') {
      onConfirm('now', undefined);
      return;
    }
    const local = mode === 'ai' ? aiTime : manualTime;
    if (!local) return;
    onConfirm(mode, dayjs(local).toISOString());
  };

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn p-[16px]">
      <div className="w-full max-w-[480px] max-h-[90vh] overflow-y-auto rounded-[16px] border border-newTableBorder bg-newBgColorInner shadow-2xl">
        {/* header */}
        <div className="flex items-center justify-between px-[24px] py-[18px] border-b border-newBorder sticky top-0 bg-newBgColorInner z-10">
          <h2 className="text-[16px] font-[600] text-newTextColor">
            When should it publish?
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex w-[32px] h-[32px] items-center justify-center rounded-[8px] text-textItemBlur hover:text-newTextColor hover:bg-newColColor"
          >
            <CrossIcon size={16} />
          </button>
        </div>

        {/* body */}
        <div className="px-[24px] py-[20px] flex flex-col gap-[12px]">
          <div className="flex flex-wrap gap-[6px]">
            {platforms.map((p) => (
              <PlatformIcon
                key={p.id}
                identifier={p.identifier}
                size={24}
                className="rounded-[6px]"
                iconClassName="min-w-[24px] min-h-[24px] rounded-[6px]"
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

          {/* Option 1 — AI suggested time */}
          <button
            type="button"
            onClick={requestAiTime}
            disabled={aiLoading}
            className={clsx(
              'text-left rounded-[12px] border-2 p-[14px] transition-colors cursor-pointer',
              mode === 'ai'
                ? 'border-[#622FF6] bg-[#622FF6]/5'
                : 'border-newTableBorder bg-newBgColor hover:border-[#A3A3A3]',
              aiLoading && 'opacity-70 cursor-wait',
            )}
          >
            <div className="flex items-start gap-[12px]">
              <div className="flex w-[34px] h-[34px] shrink-0 items-center justify-center rounded-[8px] bg-[#612BD3] text-white">
                {aiLoading ? (
                  <div className="animate-spin h-[16px] w-[16px] border-[2px] border-white border-t-transparent rounded-full" />
                ) : (
                  <SparkleIcon size={16} />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-[14px] font-[600] text-newTextColor">
                  Use AI-suggested scheduling time
                </span>
                <p className="mt-[3px] text-[12px] text-textItemBlur leading-[1.45]">
                  AI picks an optimal posting time based on platform
                  best-practices + audience engagement windows.
                </p>
                {aiTime && (
                  <div className="mt-[8px] flex flex-col gap-[4px]">
                    <input
                      type="datetime-local"
                      value={aiTime}
                      onChange={(e) => setAiTime(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full min-h-[38px] px-[10px] py-[6px] rounded-[6px] border border-newTableBorder bg-newBgColorInner text-[13px] text-newTextColor focus:outline-none focus:border-btnPrimary"
                    />
                    {aiRationale && (
                      <p className="text-[11px] text-textItemBlur italic leading-[1.4]">
                        {aiRationale}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </button>

          {/* Option 2 — Schedule yourself */}
          <div
            className={clsx(
              'rounded-[12px] border-2 p-[14px] transition-colors',
              mode === 'manual'
                ? 'border-[#622FF6] bg-[#622FF6]/5'
                : 'border-newTableBorder bg-newBgColor',
            )}
          >
            <label className="flex items-start gap-[12px] cursor-pointer">
              <div className="flex w-[34px] h-[34px] shrink-0 items-center justify-center rounded-[8px] bg-newColColor text-textItemBlur">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2" />
                  <path d="M3 9h18M8 2v4M16 2v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-[14px] font-[600] text-newTextColor">
                  Schedule yourself
                </span>
                <p className="mt-[3px] text-[12px] text-textItemBlur leading-[1.45]">
                  Pick the exact date and time.
                </p>
                <input
                  type="datetime-local"
                  value={manualTime}
                  onChange={(e) => {
                    setManualTime(e.target.value);
                    setMode('manual');
                  }}
                  className="mt-[8px] w-full min-h-[38px] px-[10px] py-[6px] rounded-[6px] border border-newTableBorder bg-newBgColorInner text-[13px] text-newTextColor focus:outline-none focus:border-btnPrimary"
                />
              </div>
            </label>
          </div>

          {/* Option 3 — Publish now */}
          <button
            type="button"
            onClick={() => setMode('now')}
            className={clsx(
              'text-left rounded-[12px] border-2 p-[14px] transition-colors cursor-pointer',
              mode === 'now'
                ? 'border-[#D82D7E] bg-[#D82D7E]/5'
                : 'border-newTableBorder bg-newBgColor hover:border-[#A3A3A3]',
            )}
          >
            <div className="flex items-start gap-[12px]">
              <div className="flex w-[34px] h-[34px] shrink-0 items-center justify-center rounded-[8px] bg-[#D82D7E] text-white">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M5 12l5 5L20 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-[14px] font-[600] text-newTextColor">
                  Publish now
                </span>
                <p className="mt-[3px] text-[12px] text-textItemBlur leading-[1.45]">
                  Send to all platforms immediately.
                </p>
              </div>
            </div>
          </button>
        </div>

        {/* footer */}
        <div className="px-[24px] py-[16px] border-t border-newBorder flex items-center justify-end gap-[10px] sticky bottom-0 bg-newBgColorInner">
          <button
            type="button"
            onClick={onClose}
            className="text-[14px] font-[600] text-textItemBlur hover:text-newTextColor px-[16px] h-[40px] rounded-[8px] cursor-pointer"
          >
            Back
          </button>
          <button
            type="button"
            disabled={!canConfirm()}
            onClick={handleConfirm}
            className={clsx(
              'text-white text-[14px] font-[600] min-w-[140px] h-[40px] rounded-[8px] px-[20px] cursor-pointer',
              mode === 'now' ? 'bg-[#D82D7E]' : 'bg-[#612BD3]',
              !canConfirm() && 'opacity-60 cursor-not-allowed',
            )}
          >
            {mode === 'now' ? 'Publish now' : 'Schedule'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ScheduleDialog;
