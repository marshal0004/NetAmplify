'use client';

// NetAmplify Web — MediaStrip (composer media upload, postflare pattern).
//
// Ported from postflare src/components/media/MediaStrip.tsx +
// ItemEditor.tsx's drop/paste handling, adapted:
//   - NO library picker (postflare's MediaLibraryPicker is dropped — the
//     postcard stays light and no extra storage listing is needed)
//   - postflare's useFileDrop/useUploader hooks → plain React here; the
//     upload itself is api.upload.uploadFile (POST /api/upload, the same
//     endpoint the old Vite PostCardComposer used)
//   - drag reorder (postflare MediaStrip draggable thumbs) + arrow buttons
//     (postflare has both; arrows cover touch, where HTML5 drag doesn't fire)
//
// Limits mirror the backend exactly (upload.controller.ts +
// POSTCARD_CREATE_SCHEMA):
//   - allowed: .jpg .jpeg .png .gif .webp .mp4
//   - 50MB per file (MAX_UPLOAD_SIZE_MB default)
//   - 10 files per post (mediaUrls max — Discord's attachment limit)
//
// Paste: a document-level CAPTURE-phase listener intercepts pasted files
// BEFORE TipTap's EditorImage node can inline them as base64 — pasting a
// screenshot uploads it to /uploads and pins it to the strip instead.

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import clsx from 'clsx';
import { CrossIcon } from '@/components/ui/icons';
import { hasExtension } from '@/lib/has.extension';

const ACCEPT = 'image/jpeg,image/png,image/gif,image/webp,video/mp4';
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4'];
const MAX_FILES = 10; // POSTCARD_CREATE_SCHEMA mediaUrls max (Discord's limit)
const MAX_SIZE_MB = 50; // upload.controller MAX_FILE_SIZE default

export interface MediaStripProps {
  /** the post's media URLs (relative /uploads/... paths) */
  mediaUrls: string[];
  /** setter — appends/removes/reorders propagate to the composer state */
  onChange: (urls: string[]) => void;
  /** single-file uploader (api.upload.uploadFile) */
  uploadFile: (file: File) => Promise<{ url: string }>;
  /** disables the strip while the composer is publishing */
  disabled?: boolean;
}

const isVideo = (path: string) => hasExtension(path, 'mp4');

export const MediaStrip: React.FC<MediaStripProps> = (props) => {
  const { mediaUrls, onChange, uploadFile, disabled = false } = props;

  const inputRef = useRef<HTMLInputElement>(null);
  // number of uploads in flight (renders that many spinner tiles)
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  // HTML5 drag-reorder index (a thumb being dragged over another)
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const total = mediaUrls.length + uploadingCount;

  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      setUploadError(null);

      const files = Array.from(fileList);
      if (!files.length) return;

      // ---- validate against the backend rules BEFORE uploading -----------
      const room = MAX_FILES - mediaUrls.length - uploadingCount;
      if (room <= 0) {
        setUploadError(`Maximum ${MAX_FILES} media files per post.`);
        return;
      }
      if (files.length > room) {
        setUploadError(
          `Only ${room} more file${room === 1 ? '' : 's'} allowed (max ${MAX_FILES} per post).`,
        );
        files.length = room;
      }

      const valid: File[] = [];
      for (const file of files) {
        const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
        if (!ALLOWED_EXTENSIONS.includes(ext)) {
          setUploadError(
            `"${file.name}" is not supported. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`,
          );
          continue;
        }
        if (file.size > MAX_SIZE_MB * 1024 * 1024) {
          setUploadError(
            `"${file.name}" is larger than ${MAX_SIZE_MB}MB.`,
          );
          continue;
        }
        valid.push(file);
      }
      if (!valid.length) return;

      // ---- upload (each file independently; failures surface inline) -----
      setUploadingCount((n) => n + valid.length);
      const settled = await Promise.allSettled(
        valid.map((file) => uploadFile(file)),
      );
      const urls: string[] = [];
      let firstError: string | null = null;
      for (const result of settled) {
        if (result.status === 'fulfilled') {
          urls.push(result.value.url);
        } else if (!firstError) {
          firstError =
            result.reason instanceof Error
              ? result.reason.message
              : 'Upload failed';
        }
      }
      if (urls.length) onChange([...mediaUrls, ...urls]);
      if (firstError) setUploadError(firstError);
      setUploadingCount((n) => n - valid.length);
    },
    [mediaUrls, uploadingCount, uploadFile, onChange],
  );

  // ---- paste anywhere in the composer → upload (capture: beats TipTap's --
  // ---- inline-image paste to it) ------------------------------------------
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (!files?.length) return; // normal text paste flows through
      e.preventDefault();
      e.stopPropagation();
      if (!disabled) void addFiles(files);
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, [addFiles, disabled]);

  // ---- drag & drop onto the strip ------------------------------------------
  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDropActive(false);
      if (disabled) return;
      if (e.dataTransfer?.files?.length) void addFiles(e.dataTransfer.files);
    },
    [addFiles, disabled],
  );

  const move = useCallback(
    (from: number, to: number) => {
      if (from === to || to < 0 || to >= mediaUrls.length) return;
      const next = [...mediaUrls];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      onChange(next);
    },
    [mediaUrls, onChange],
  );

  const remove = useCallback(
    (idx: number) => {
      onChange(mediaUrls.filter((_, i) => i !== idx));
    },
    [mediaUrls, onChange],
  );

  const openPicker = useCallback(() => {
    if (!disabled && total < MAX_FILES) inputRef.current?.click();
  }, [disabled, total]);

  // ---- render ---------------------------------------------------------------
  return (
    <div className="flex flex-col gap-[6px]">
      <div className="flex items-center justify-between">
        <div className="text-[13px] font-[500] text-newTextColor">
          Media
          <span className="ms-[6px] text-[12px] text-textItemBlur">
            images &amp; video · up to {MAX_FILES}
          </span>
        </div>
        <button
          type="button"
          onClick={openPicker}
          disabled={disabled || total >= MAX_FILES}
          className="flex h-[30px] items-center gap-[6px] rounded-[8px] bg-btnSimple px-[10px] text-[12px] font-[600] text-newTextColor transition hover:bg-btnPrimary hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          + Add media
        </button>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={onDrop}
        className={clsx(
          'rounded-[10px] border border-dashed p-[10px] transition',
          dropActive
            ? 'border-btnPrimary bg-btnPrimary/5'
            : 'border-newTableBorder',
        )}
      >
        {/* thumbnail row (postflare MediaStrip: remove + reorder per thumb) */}
        {(mediaUrls.length > 0 || uploadingCount > 0) && (
          <div className="mb-[10px] flex flex-wrap gap-[8px]">
            {mediaUrls.map((url, i) => (
              <div
                key={`${url}-${i}`}
                draggable={!disabled}
                onDragStart={() => setDragIdx(i)}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverIdx(i);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragIdx !== null) move(dragIdx, i);
                  setDragIdx(null);
                  setOverIdx(null);
                  setDropActive(false);
                }}
                className={clsx(
                  'group relative h-[72px] w-[72px] cursor-grab overflow-hidden rounded-[8px] border border-nxBorder bg-nxSurface1',
                  dragIdx === i && 'opacity-40',
                  overIdx === i && dragIdx !== null && dragIdx !== i
                    ? 'border-[1.5px] border-btnPrimary'
                    : 'border-newTableBorder',
                )}
                title={isVideo(url) ? 'Video' : 'Image'}
              >
                {isVideo(url) ? (
                  <video
                    src={url}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={url}
                    alt={`media ${i + 1}`}
                    className="h-full w-full object-cover"
                  />
                )}

                {/* remove */}
                <button
                  type="button"
                  aria-label={`Remove media ${i + 1}`}
                  onClick={() => remove(i)}
                  disabled={disabled}
                  className="absolute end-[3px] top-[3px] flex h-[18px] w-[18px] items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition group-hover:opacity-100 hover:bg-[#FF3F3F] disabled:hidden"
                >
                  <CrossIcon size={8} />
                </button>

                {/* reorder arrows (touch-friendly; drag covers desktop) */}
                <div className="absolute bottom-[3px] end-[3px] flex gap-[3px] opacity-0 transition group-hover:opacity-100">
                  <button
                    type="button"
                    aria-label="Move earlier"
                    onClick={() => move(i, i - 1)}
                    disabled={disabled || i === 0}
                    className="flex h-[18px] w-[18px] items-center justify-center rounded-[4px] bg-black/70 text-[10px] text-white disabled:opacity-30"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Move later"
                    onClick={() => move(i, i + 1)}
                    disabled={disabled || i === mediaUrls.length - 1}
                    className="flex h-[18px] w-[18px] items-center justify-center rounded-[4px] bg-black/70 text-[10px] text-white disabled:opacity-30"
                  >
                    ›
                  </button>
                </div>

                {/* order badge */}
                <div className="absolute start-[3px] top-[3px] rounded-[4px] bg-black/60 px-[4px] text-[10px] font-[600] text-white">
                  {i + 1}
                </div>
              </div>
            ))}

            {/* one spinner tile per in-flight upload */}
            {Array.from({ length: uploadingCount }).map((_, i) => (
              <div
                key={`uploading-${i}`}
                className="flex h-[72px] w-[72px] items-center justify-center rounded-[8px] border border-nxBorder bg-nxSurface1"
              >
                <div className="animate-spin h-[18px] w-[18px] border-[3px] border-btnPrimary border-t-transparent rounded-full" />
              </div>
            ))}
          </div>
        )}

        {/* the drop-zone / empty hint (postflare ItemEditor drop zone) */}
        <button
          type="button"
          onClick={openPicker}
          disabled={disabled || total >= MAX_FILES}
          className="flex w-full flex-col items-center justify-center gap-[4px] rounded-[8px] px-[12px] py-[12px] text-center transition hover:bg-boxHover disabled:cursor-not-allowed disabled:opacity-50"
        >
          <div className="text-[13px] text-textItemBlur">
            {dropActive
              ? 'Drop to attach'
              : mediaUrls.length
                ? 'Drop more here, paste, or click Add media'
                : 'Drag & drop an image or video here, paste it, or click Add media'}
          </div>
          <div className="text-[11px] text-textItemBlur">
            {ALLOWED_EXTENSIONS.join(' · ')} — max {MAX_SIZE_MB}MB each
          </div>
        </button>
      </div>

      {uploadError && (
        <div className="text-[12px] text-[#FF3F3F]">{uploadError}</div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = ''; // allow re-picking the same file
        }}
      />
    </div>
  );
};

export default MediaStrip;
