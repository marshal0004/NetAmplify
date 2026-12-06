'use client';

// NetAmplify Web — ScheduleDialog (Dialog #2 in the publish flow).
//
// Opens after the user has reviewed the per-platform (or shared) postcards in
// the vertical-stack preview. Offers two publishing options:
//
//   1. "Schedule yourself" → manual datetime-local picker. A best-posting-
//      times reference table (per platform) sits right above it: rows for
//      the platforms selected in this post are highlighted, and clicking a
//      row's peak window pre-fills the picker with that platform's next
//      peak slot (e.g. Instagram → next Thursday 9 AM, user's local time).
//   2. "Publish now" → publish immediately, no scheduling.
//
// (The old "AI-suggested scheduling time" option was removed — scheduling is
// now fully manual, informed by the static best-times table.)
//
// Returns the chosen mode + (when applicable) the ISO scheduledAt to the
// composer, which then fans out the publish call with per-platform aiContent.

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { PlatformIcon } from '@/components/PlatformIcon';
import { CrossIcon } from '@/components/ui/icons';
import {
  PLATFORM_BEST_TIMES,
  BEST_FOR_ALL,
  nextPeakDate,
  toDatetimeLocal,
} from '@/lib/best-times';
import { platformIcon } from '@/lib/platforms';
import type { ComposerIntegration } from './previews/integration.context';

type Mode = 'manual' | 'now';

export interface ScheduleDialogProps {
  open: boolean;
  /** The selected platforms — drives which best-times rows are highlighted. */
  platforms: ComposerIntegration[];
  /** Platform enum values for the selected platforms (parallel to `platforms`). */
  platformEnums: string[];
  onClose: () => void;
  /** Called with the chosen mode + the ISO scheduledAt (undefined for 'now'). */
  onConfirm: (mode: Mode, scheduledAt?: string) => void;
}

export const ScheduleDialog: React.FC<ScheduleDialogProps> = ({
  open,
  platforms,
  platformEnums,
  onClose,
  onConfirm,
}) => {
  const [mode, setMode] = useState<Mode>('now');
  const [manualTime, setManualTime] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Reset state every time the dialog opens fresh.
  useEffect(() => {
    if (!open) return;
    setMode('now');
    setManualTime('');
    setError(null);
  }, [open]);

  // The best-times rows relevant to THIS post: only platforms NetAmplify can
  // publish to that the user actually selected (deduped — X OAuth + X cookie
  // share one row).
  const selectedEnums = useMemo(
    () => [...new Set(platformEnums.map((e) => e.toUpperCase()))],
    [platformEnums],
  );
  const relevantRows = useMemo(() => {
    const byEnum = new Map(PLATFORM_BEST_TIMES.map((r) => [r.platform, r]));
    const seen = new Set<string>();
    const rows = [];
    for (const e of selectedEnums) {
      const row = byEnum.get(e);
      if (!row || seen.has(row.name)) continue;
      seen.add(row.name);
      rows.push(row);
    }
    return rows;
  }, [selectedEnums]);

  // The overall next peak across the selected platforms (the "best overlap"
  // hint) — the soonest upcoming peak slot among the highlighted rows.
  const soonestPeak = useMemo(() => {
    if (!relevantRows.length) return null;
    let best: { row: (typeof relevantRows)[number]; at: Date } | null = null;
    for (const row of relevantRows) {
      const at = nextPeakDate(row.peak.day, row.peak.hour);
      if (!best || at < best.at) best = { row, at };
    }
    return best;
  }, [relevantRows]);

  // One schedule time is shared by every platform in the fan-out — with 2+
  // platforms no single per-platform peak is "the" right answer, so surface
  // the researched cross-platform overlap slot ("Best for all") instead.
  const showBestForAll = relevantRows.length >= 2;

  if (!open) return null;

  const canConfirm = () => {
    if (mode === 'now') return true;
    if (mode === 'manual') return !!manualTime;
    return false;
  };

  /** Pre-fill the picker with a platform's next peak slot. */
  const applyPeak = (day: number, hour: number) => {
    const d = nextPeakDate(day, hour);
    setManualTime(toDatetimeLocal(d));
    setMode('manual');
    setError(null);
  };

  const handleConfirm = () => {
    if (mode === 'now') {
      onConfirm('now', undefined);
      return;
    }
    if (!manualTime) return;
    const iso = dayjs(manualTime).toISOString();
    if (!iso || dayjs(manualTime).isBefore(dayjs())) {
      setError('Pick a time in the future.');
      return;
    }
    onConfirm(mode, iso);
  };

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn p-[16px]">
      <div className="w-full max-w-[560px] max-h-[90vh] overflow-y-auto rounded-[16px] border border-newTableBorder bg-newBgColorInner shadow-2xl scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner">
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
        <div className="px-[24px] py-[20px] flex flex-col gap-[14px]">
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

          {/* Option 1 — Schedule yourself (picker + best-times table) */}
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
                  Pick the exact date and time — or click a peak window in the
                  table below to pre-fill the best slot.
                </p>
              </div>
            </label>
            <input
              type="datetime-local"
              value={manualTime}
              onChange={(e) => {
                setManualTime(e.target.value);
                setMode('manual');
              }}
              aria-label="Scheduled date and time"
              className="mt-[10px] w-full min-h-[38px] px-[10px] py-[6px] rounded-[6px] border border-newTableBorder bg-newBgColorInner text-[13px] text-newTextColor focus:outline-none focus:border-btnPrimary"
            />

            {/* Best-times reference table (only the platforms in this post) */}
            {relevantRows.length > 0 && (
              <div className="mt-[12px] rounded-[10px] border border-newTableBorder overflow-hidden">
                <div className="px-[12px] py-[8px] bg-newBgColor border-b border-newTableBorder flex items-center justify-between gap-[8px] flex-wrap">
                  <span className="text-[11px] font-[700] uppercase tracking-wide text-textItemBlur">
                    Best times to post
                  </span>
                  {showBestForAll ? (
                    <button
                      type="button"
                      onClick={() =>
                        applyPeak(BEST_FOR_ALL.peak.day, BEST_FOR_ALL.peak.hour)
                      }
                      className="flex items-center gap-[5px] text-[11px] font-[700] text-white bg-[#612BD3] hover:bg-[#622FF6] rounded-full px-[10px] py-[3px] cursor-pointer whitespace-nowrap transition-colors"
                      title={`Pre-fill the cross-platform overlap slot (next ${BEST_FOR_ALL.peakWindow}, covers all ${relevantRows.length} selected platforms)`}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 16.9 5.9 20.4l1.5-6.8L2.2 9l6.9-.7L12 2z" />
                      </svg>
                      Best for all: {BEST_FOR_ALL.peakWindow}
                    </button>
                  ) : (
                    soonestPeak && (
                      <button
                        type="button"
                        onClick={() =>
                          applyPeak(soonestPeak.row.peak.day, soonestPeak.row.peak.hour)
                        }
                        className="text-[11px] font-[600] text-[#612BD3] hover:text-[#622FF6] cursor-pointer whitespace-nowrap"
                        title={`Pre-fill the next peak slot (${soonestPeak.row.name} ${soonestPeak.row.peakWindow})`}
                      >
                        Soonest peak: {soonestPeak.row.name}{' '}
                        {toDatetimeLocal(soonestPeak.at)}
                      </button>
                    )
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px] border-collapse min-w-[440px]">
                    <thead>
                      <tr className="text-textItemBlur">
                        <th className="text-left font-[600] px-[12px] py-[6px]">Platform</th>
                        <th className="text-left font-[600] px-[12px] py-[6px]">Best days</th>
                        <th className="text-left font-[600] px-[12px] py-[6px]">Best times (local)</th>
                        <th className="text-left font-[600] px-[12px] py-[6px]">Peak window</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Cross-platform overlap row — only meaningful when
                          this post fans out to multiple platforms. */}
                      {showBestForAll && (
                        <tr
                          key={BEST_FOR_ALL.platform}
                          className="border-t border-newTableBorder bg-[#612BD3]/5"
                        >
                          <td className="px-[12px] py-[7px]">
                            <span className="flex items-center gap-[7px] text-newTextColor font-[700]">
                              <span className="flex w-[16px] h-[16px] items-center justify-center rounded-[4px] bg-[#612BD3] text-white">
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                  <path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 16.9 5.9 20.4l1.5-6.8L2.2 9l6.9-.7L12 2z" />
                                </svg>
                              </span>
                              {BEST_FOR_ALL.name}
                              <span className="font-[400] text-[11px] text-textItemBlur">
                                (covers all {relevantRows.length})
                              </span>
                            </span>
                          </td>
                          <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                            {BEST_FOR_ALL.bestDays}
                          </td>
                          <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                            {BEST_FOR_ALL.bestTimes}
                          </td>
                          <td className="px-[12px] py-[7px] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                applyPeak(BEST_FOR_ALL.peak.day, BEST_FOR_ALL.peak.hour)
                              }
                              title={`Pre-fill the next ${BEST_FOR_ALL.peakWindow} (cross-platform overlap, ${BEST_FOR_ALL.bestDays} ${BEST_FOR_ALL.bestTimes})`}
                              className="font-[700] text-white bg-[#612BD3] hover:bg-[#622FF6] cursor-pointer rounded-full px-[9px] py-[2px] transition-colors"
                            >
                              {BEST_FOR_ALL.peakWindow}
                            </button>
                          </td>
                        </tr>
                      )}
                      {relevantRows.map((row) => (
                        <tr
                          key={row.platform}
                          className="border-t border-newTableBorder"
                        >
                          <td className="px-[12px] py-[7px]">
                            <span className="flex items-center gap-[7px] text-newTextColor font-[600]">
                              <PlatformIcon
                                identifier={platformIcon(row.platform)}
                                size={16}
                                className="rounded-[4px]"
                                iconClassName="min-w-[16px] min-h-[16px] rounded-[4px]"
                              />
                              {row.name}
                            </span>
                          </td>
                          <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                            {row.bestDays}
                          </td>
                          <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                            {row.bestTimes}
                          </td>
                          <td className="px-[12px] py-[7px] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => applyPeak(row.peak.day, row.peak.hour)}
                              title={`Pre-fill the next ${row.peakWindow} (${row.name} peak)`}
                              className="font-[700] text-[#612BD3] hover:text-[#622FF6] cursor-pointer bg-[#612BD3]/10 hover:bg-[#612BD3]/20 rounded-full px-[9px] py-[2px] transition-colors"
                            >
                              {row.peakWindow}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="px-[12px] py-[7px] text-[11px] text-textItemBlur border-t border-newTableBorder leading-[1.4]">
                  Times are in your local timezone. Click a peak window to
                  pre-fill the picker with its next occurrence. Posting to
                  multiple platforms? "Best for all" is the researched
                  cross-platform overlap slot (Tue–Wed 12–6 PM, Sprout Social
                  ~2B-engagement study + Buffer 52M-post study) — one time
                  that lands inside every selected platform's high-engagement
                  band.
                </p>
              </div>
            )}
          </div>

          {/* Option 2 — Publish now */}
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
