'use client';

// NetAmplify Web — Input.
//
// Styled to Postiz's input language (automation.select.component.tsx /
// auth forms): border-newTableBorder, bg-newBgColorInner, rounded-[8px],
// 14px text, focus ring on btnPrimary. Replaces native inputs styled
// ad-hoc per page.

import { forwardRef, InputHTMLAttributes } from 'react';
import clsx from 'clsx';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, className, id, ...props }, ref) => {
    const inputId =
      id || (label ? `input-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
    return (
      <div className="flex flex-col gap-[4px]">
        {label && (
          <label
            htmlFor={inputId}
            className="text-[13px] font-[500] text-newTextColor"
          >
            {label}
          </label>
        )}
        <input
          id={inputId}
          ref={ref}
          className={clsx(
            'w-full min-h-[40px] px-[12px] py-[8px] rounded-[10px] border border-nxBorder bg-nxSurface2 text-[14px] text-newTextColor placeholder:text-textItemBlur focus:outline-none focus:border-btnPrimary focus:shadow-[0_0_0_2px_var(--new-btn-primary)]',
            error && 'border-red-500',
            className,
          )}
          {...props}
        />
        {error && <span className="text-[12px] text-red-400">{error}</span>}
      </div>
    );
  },
);

Input.displayName = 'Input';
