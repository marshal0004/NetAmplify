'use client';

// NetAmplify Web — Tags (M6), ported from Postiz
// apps/frontend/src/components/launches/tags.component.tsx (660 lines).
//
// What is ported is the VISUAL language (per the milestone scope):
//   - tags render as rounded chips colored by tag.color with white
//     `text-shadow-tags` text (postiz list rows / popover rows);
//   - every tag row carries the postiz affordances: a PencilIcon edit
//     button and a red × delete;
//   - create/edit opens a small modal with the tag name + a color picker
//     (postiz ShowModal: Input + ColorPicker + Save);
//   - delete asks for confirmation first (postiz ConfirmDeleteModal).
//
// Adapted to NetAmplify's real surface (see ADAPTATIONS.md "M6"):
//   - data: postiz reads/writes /posts/tags through its useFetch + mutates
//     a SWR cache; NetAmplify uses the typed api.tags.* client (Bearer
//     token) with SWR over api.tags.list.
//   - this is a management PAGE (the sidebar "Tags" route), not the
//     in-composer tag selector — so the postiz popover (useClickOutside +
//     ReactTags) is replaced by the page's chip grid; useClickOutside lives
//     on in the NetAmplify Select component the rest of the app uses.
//   - color picker: postiz's ColorPicker wraps react-colorful's
//     HexColorPicker; NetAmplify keeps the same goal with a preset palette
//     of Postiz token color dots (chart slots + #942828, the postiz
//     ShowModal default) — no new dependency, same hex contract the
//     backend validates (#rrggbb).
//   - post counts: the backend TagView returns postCardIds, so every chip
//     shows "N posts" (the postiz /posts/tags response has no equivalent).
//   - errors: postiz toasts + refetch; NetAmplify (no toaster) shows an
//     inline error banner and rolls the optimistic state back.
//   - optimistic updates: rename/recolor/delete update the SWR cache
//     immediately and roll back on error; create appends the server's Tag
//     (ids come from the backend, so creation is confirmed, not guessed).

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import clsx from 'clsx';
import { api, ApiError, type Tag } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import { Input } from '@/components/ui/input';
import { AnimatedButton } from '@/components/ui/animated-button';
import {
  CheckIcon,
  CrossIcon,
  PencilIcon,
  PlusIcon,
} from '@/components/ui/icons';

/**
 * The preset palette (postiz token hexes): the six categorical chart slots
 * (globals.css --new-chart-1..6) + the postiz ShowModal default '#942828'
 * and the postiz button colors '#612bd3'/'#d82d7e'. All pass the backend's
 * #rrggbb TAG_COLOR_SCHEMA.
 */
const TAG_PALETTE = [
  '#942828',
  '#612bd3',
  '#d82d7e',
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
] as const;

const DEFAULT_TAG_COLOR = TAG_PALETTE[0];

function apiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong — try again.';
}

/** The postiz tag chip: white text on the tag's own color. */
function TagChip({ tag }: { tag: Tag }) {
  return (
    <span
      className="text-shadow-tags inline-block max-w-full truncate rounded-[6px] px-[12px] pb-[6px] pt-[4px] text-[14px] font-[600] text-white"
      style={{ backgroundColor: tag.color }}
      title={tag.name}
    >
      {tag.name}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Modals — the postiz ShowModal / ConfirmDeleteModal, on the app's dialog
// shell (fixed overlay + centered card, like the composer modal).

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, onClose, children }: ModalShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-[16px]">
      <div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex w-full max-w-[400px] flex-col gap-[16px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-[12px]">
          <div className="text-[16px] font-[600] text-newTextColor">
            {title}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[8px] text-textItemBlur transition hover:bg-boxHover hover:text-newTextColor"
          >
            <CrossIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Create/rename/recolor modal (postiz ShowModal: name + color + save). */
function TagModal({
  title,
  initialName,
  initialColor,
  onClose,
  onSave,
}: {
  title: string;
  initialName: string;
  initialColor: string;
  onClose: () => void;
  onSave: (name: string, color: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(trimmed, color);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <ModalShell title={title} onClose={onClose}>
      <Input
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="My tag"
        maxLength={50}
        autoFocus
      />
      <div className="flex flex-col gap-[8px]">
        <span className="text-[13px] font-[500] text-newTextColor">
          Tag color
        </span>
        {/* the postiz ShowModal default color, as a palette of token dots */}
        <div className="flex flex-wrap gap-[8px]">
          {TAG_PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Pick color ${c}`}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              className={clsx(
                'flex h-[28px] w-[28px] items-center justify-center rounded-full border-2 transition',
                c === color
                  ? 'border-newTextColor'
                  : 'border-transparent opacity-80 hover:opacity-100',
              )}
              style={{ backgroundColor: c }}
            >
              {c === color && (
                <CheckIcon size={12} className="text-white drop-shadow" />
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-[8px] text-[12px] text-textItemBlur">
          <span
            className="inline-block h-[14px] w-[14px] rounded-[4px]"
            style={{ backgroundColor: color }}
            aria-hidden
          />
          <span className="uppercase">{color}</span>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={onClose}
          className="rounded-[8px] border border-newTableBorder px-[14px] py-[8px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-[8px] bg-btnPrimary px-[14px] py-[8px] text-[13px] font-[600] text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </ModalShell>
  );
}

/** Delete confirmation (postiz ConfirmDeleteModal). */
function ConfirmDeleteModal({
  tag,
  onClose,
  onConfirm,
}: {
  tag: Tag;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <ModalShell
      title="Delete Tag"
      onClose={() => !confirming && onClose()}
    >
      <p className="text-[14px] text-newTextColor">
        Are you sure you want to delete the tag &quot;{tag.name}&quot;? It
        will be detached from all PostCards.
      </p>
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={onClose}
          disabled={confirming}
          className="rounded-[8px] border border-newTableBorder px-[14px] py-[8px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={async () => {
            setConfirming(true);
            await onConfirm();
            onClose();
          }}
          disabled={confirming}
          className="rounded-[8px] bg-red-500 px-[14px] py-[8px] text-[13px] font-[600] text-white transition hover:bg-red-600 disabled:opacity-50"
        >
          {confirming ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// The view

export function TagsView() {
  const token = getTokenCookie();
  const { data, isLoading, mutate } = useSWR(
    token ? ['tags', token] : null,
    () => api.tags.list(token!),
    { revalidateOnFocus: false },
  );
  const tags = data ?? [];

  // inline error banner (postiz toasts have no NetAmplify equivalent)
  const [error, setError] = useState('');
  // { mode: 'create' } | { mode: 'edit', tag } | { mode: 'delete', tag }
  const [dialog, setDialog] = useState<
    | { mode: 'create' }
    | { mode: 'edit'; tag: Tag }
    | { mode: 'delete'; tag: Tag }
    | null
  >(null);

  const rollBack = useCallback(
    async (prev: Tag[] | undefined) => {
      await mutate(prev, { revalidate: false });
    },
    [mutate],
  );

  /** Optimistic rename/recolor — cache first, rollback on error. */
  const updateTag = useCallback(
    async (tag: Tag, name: string, color: string) => {
      const prev = tags;
      await mutate(
        (list) =>
          (list ?? []).map((t) =>
            t.id === tag.id ? { ...t, name, color } : t,
          ),
        { revalidate: false },
      );
      try {
        const updated = await api.tags.update(token!, tag.id, name, color);
        await mutate(
          (list) => (list ?? []).map((t) => (t.id === updated.id ? updated : t)),
          { revalidate: false },
        );
      } catch (err) {
        await rollBack(prev);
        setError(`Could not update "${tag.name}": ${apiErrorMessage(err)}`);
        throw err;
      }
    },
    [tags, mutate, rollBack, token],
  );

  /** Optimistic delete — cache first, rollback on error. */
  const deleteTag = useCallback(
    async (tag: Tag) => {
      const prev = tags;
      await mutate(
        (list) => (list ?? []).filter((t) => t.id !== tag.id),
        { revalidate: false },
      );
      try {
        await api.tags.remove(token!, tag.id);
      } catch (err) {
        await rollBack(prev);
        setError(`Could not delete "${tag.name}": ${apiErrorMessage(err)}`);
      }
    },
    [tags, mutate, rollBack, token],
  );

  /** Create — appended from the server's Tag (ids are server-side). */
  const createTag = useCallback(
    async (name: string, color: string) => {
      try {
        const created = await api.tags.create(token!, name, color);
        await mutate((list) => [created, ...(list ?? [])], {
          revalidate: false,
        });
      } catch (err) {
        setError(`Could not create "${name}": ${apiErrorMessage(err)}`);
        throw err;
      }
    },
    [mutate, token],
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
      <div className="w-full max-w-[1280px] mx-auto p-[24px] mobile:p-[16px] flex flex-col gap-[20px]">
        <div className="flex flex-wrap items-end justify-between gap-[12px]">
          {/* M12: header <Title/> is the H1 ("Tags"); keep only subtitle. */}
          <p className="text-[13px] text-textItemBlur">
            Color-coded labels for your PostCards.
          </p>
          {/* the postiz "Add New Tag" button (popover variant: bg-[#612BD3]) */}
          <AnimatedButton
            type="button"
            onClick={() => {
              setError('');
              setDialog({ mode: 'create' });
            }}
          >
            <span className="inline-flex items-center gap-[6px]">
              <PlusIcon size={18} />
              Add New Tag
            </span>
          </AnimatedButton>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-[12px] rounded-[8px] border border-red-400/40 bg-red-400/10 p-[14px] text-[13px] leading-[1.5] text-red-400"
          >
            <span className="min-w-0 break-words">{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error"
              className="shrink-0 rounded-[6px] p-[2px] transition hover:bg-red-400/10"
            >
              <CrossIcon size={14} />
            </button>
          </div>
        )}

        {/* M12: no mega card around the list — rows are transparent with 1px
            hairline dividers + Surface-2 hover (matches History). */}
        <div className="flex flex-col">
          {isLoading ? (
            // skeleton rows (the app's bg-newSettings pulse pattern)
            <div className="flex flex-col">
              {Array.from({ length: 4 }, (_, i) => (
                <div
                  key={i}
                  className="flex items-center gap-[12px] border-b border-newTableBorder px-[12px] py-[14px] last:border-b-0"
                >
                  <div className="h-[28px] w-[120px] rounded-[6px] bg-newSettings animate-pulse" />
                  <div className="h-[12px] w-[60px] rounded-[4px] bg-newSettings animate-pulse" />
                </div>
              ))}
            </div>
          ) : tags.length === 0 ? (
            // honest empty state — no tags until one is created
            <div className="flex flex-col items-center justify-center gap-[8px] px-[16px] py-[48px] text-center">
              <p className="text-[15px] font-[600] text-newTextColor">
                No tags yet
              </p>
              <p className="max-w-[360px] text-[13px] text-textItemBlur">
                Create your first tag to label PostCards by project, stack or
                campaign — each with its own color.
              </p>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setDialog({ mode: 'create' });
                }}
                className="mt-[4px] flex h-[36px] items-center gap-[8px] rounded-[8px] bg-btnPrimary px-[14px] text-[13px] font-[600] text-white transition hover:opacity-90"
              >
                <PlusIcon size={16} />
                Add New Tag
              </button>
            </div>
          ) : (
            // the chip list (postiz list rows: chip + meta + pencil + red ×)
            <div className="flex flex-col">
              {tags.map((tag) => (
                <div
                  key={tag.id}
                  className="flex min-h-[56px] items-center gap-[12px] border-b border-nxHairline px-[12px] py-[10px] last:border-b-0 mobile:flex-wrap transition hover:bg-boxHover"
                >
                  <TagChip tag={tag} />
                  {tag.postCardIds && (
                    <span className="shrink-0 text-[13px] text-textItemBlur">
                      {tag.postCardIds.length}
                      {tag.postCardIds.length === 1 ? ' post' : ' posts'}
                    </span>
                  )}
                  <div className="ms-auto flex shrink-0 items-center gap-[4px]">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setDialog({ mode: 'edit', tag });
                      }}
                      aria-label={`Edit tag ${tag.name}`}
                      className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-textItemBlur transition hover:bg-boxHover hover:text-newTextColor"
                    >
                      <PencilIcon size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setDialog({ mode: 'delete', tag });
                      }}
                      aria-label={`Delete tag ${tag.name}`}
                      className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-[14px] font-[600] text-red-500 transition hover:bg-boxHover"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {dialog?.mode === 'create' && (
        <TagModal
          title="Add New Tag"
          initialName=""
          initialColor={DEFAULT_TAG_COLOR}
          onClose={() => setDialog(null)}
          onSave={createTag}
        />
      )}
      {dialog?.mode === 'edit' && (
        <TagModal
          title="Edit Tag"
          initialName={dialog.tag.name}
          initialColor={dialog.tag.color}
          onClose={() => setDialog(null)}
          onSave={(name, color) => updateTag(dialog.tag, name, color)}
        />
      )}
      {dialog?.mode === 'delete' && (
        <ConfirmDeleteModal
          tag={dialog.tag}
          onClose={() => setDialog(null)}
          onConfirm={() => deleteTag(dialog.tag)}
        />
      )}
    </div>
  );
}
