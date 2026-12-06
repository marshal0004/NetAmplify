'use client';

// NetAmplify Web — Select.
//
// A generic replacement for every native <select>, following Postiz's
// select pattern (automation.select.component.tsx / tags.component.tsx):
// a trigger button + absolute dropdown list, closed by a click-outside
// listener. Postiz uses @mantine/hooks useClickOutside; NetAmplify
// implements the same listener locally to avoid pulling Mantine into the
// web bundle for one hook (logged in ADAPTATIONS.md).

import {
  FC,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import { DropdownArrowIcon } from './icons';

export interface SelectOption {
  value: string;
  label: string;
  /** optional icon node rendered before the label (both in the list and the trigger) */
  icon?: ReactNode;
}

export interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** placeholder shown when value = '' */
  placeholder?: string;
  className?: string;
  /** disable the whole control */
  disabled?: boolean;
  /** rendered at the bottom of the list (e.g. "create new…" action) */
  footer?: ReactNode;
  /** accessible name for the trigger button (M4 History filter) */
  'aria-label'?: string;
}

export const Select: FC<SelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  className,
  disabled,
  footer,
  'aria-label': ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // click-outside (mantine useClickOutside equivalent)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const onKey = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  }, [open]);

  const selected = options.find((o) => o.value === value);

  return (
    <div
      className={clsx('relative', disabled && 'opacity-50', className)}
      ref={rootRef}
      onKeyDown={onKey}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-[10px] min-h-[40px] px-[12px] py-[8px] rounded-[10px] border border-nxBorder bg-nxSurface2 text-start hover:border-newTextColor/60 disabled:cursor-not-allowed focus:outline-none focus:border-btnPrimary focus:shadow-[0_0_0_2px_var(--new-btn-primary)]"
      >
        <div className="flex-1 min-w-0 flex items-center gap-[8px]">
          {selected?.icon}
          <span
            className={clsx(
              'text-[14px] truncate',
              !selected && 'text-textItemBlur',
            )}
          >
            {selected ? selected.label : placeholder}
          </span>
        </div>
        <DropdownArrowIcon
          rotated={open}
          size={20}
          className="shrink-0 text-textItemBlur"
        />
      </button>
      {open && (
        <div
          role="listbox"
          className="mt-[4px] absolute z-[100] w-full flex flex-col p-[4px] rounded-[14px] border border-nxBorder bg-nxSurface1 max-h-[320px] overflow-y-auto shadow-menu"
        >
          {options.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className={clsx(
                'w-full text-start px-[10px] min-h-[36px] rounded-[6px] text-[14px] flex items-center gap-[8px] hover:bg-boxHover',
                option.value === value && 'bg-boxHover',
              )}
            >
              {option.icon}
              <span className="truncate">{option.label}</span>
            </button>
          ))}
          {footer && (
            <>
              <div className="h-[1px] bg-newTableBorder my-[4px]" />
              {footer}
            </>
          )}
        </div>
      )}
    </div>
  );
};
