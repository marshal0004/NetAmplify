// NetAmplify Web — icon subset.
//
// Ported from postiz apps/frontend/src/components/ui/icons/index.tsx —
// only the icons the web app uses; SVGs are copied verbatim.
// Adaptation: postiz's icons swap fill for light/dark via a modeEmitter +
// useCookie subscription inside every icon; NetAmplify's subset uses
// stroke/fill="currentColor" only, which follows the text color in both
// themes — so the emitter wiring is dropped.

import React, { FC, SVGProps } from 'react';
import clsx from 'clsx';

export type IconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

// DropdownArrowIcon (postiz index.tsx:241)
export const DropdownArrowIcon: FC<IconProps & { rotated?: boolean }> = ({
  size = 20,
  className,
  rotated,
  ...props
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    className={clsx(rotated && 'rotate-180', 'transition-transform', className)}
    {...props}
  >
    <path
      d="M7.4563 8L12.5437 8C12.9494 8 13.1526 8.56798 12.8657 8.90016L10.322 11.8456C10.1442 12.0515 9.85583 12.0515 9.67799 11.8456L7.13429 8.90016C6.84741 8.56798 7.05059 8 7.4563 8Z"
      fill="currentColor"
    />
  </svg>
);

// PlusIcon (postiz index.tsx:360)
export const PlusIcon: FC<IconProps> = ({ size = 16, className, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    className={className}
    {...props}
  >
    <path
      d="M8.00065 3.33301V12.6663M3.33398 7.99967H12.6673"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// CheckmarkIcon — postiz index.tsx "Checkmark Icon"
export const CheckIcon: FC<IconProps> = ({
  size = 16,
  className,
  ...props
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    className={className}
    {...props}
  >
    <path
      d="M2.66602 8.66589L5.99935 11.9992L13.3327 4.66589"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// CrossIcon (for dismissive/close affordances)
export const CrossIcon: FC<IconProps> = ({
  size = 16,
  className,
  ...props
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    className={className}
    {...props}
  >
    <path
      d="M3.33398 3.33301L12.6673 12.6663M12.6673 3.33301L3.33398 12.6663"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// ChevronUpIcon (postiz index.tsx:123) — copied verbatim for the calendar
// port (month view "show less" on phones).
export const ChevronUpIcon: FC<IconProps> = ({
  size = 20,
  className,
  ...props
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    className={className}
    {...props}
  >
    <path
      d="M15 12.5L10 7.5L5 12.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
