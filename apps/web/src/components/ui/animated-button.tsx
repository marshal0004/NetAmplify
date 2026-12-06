'use client';

// From Uiverse.io by gharsh11032000 - https://uiverse.io/gharsh11032000/loud-chicken-53
// (Author: gharsh11032000 / Harsh Gupta, MIT License)
//
// Adapted for NetAmplify: the generic "animated-button" class is scoped to
// .nx-anim-btn (see globals.css) to avoid collisions with existing styles;
// the accent is driven by --nx-anim-accent (brand violet) so it follows the
// app's conventions. Structure, animations and behaviour (circle fill, arrow
// slide, pill -> 12px radius morph, 0.95 active scale) are unchanged from the
// Uiverse source. Used for the app's primary CTAs (Publish, New post, Add New
// Tag, login/signup submit).

import { ButtonHTMLAttributes, forwardRef, ReactNode } from 'react';
import clsx from 'clsx';

const ARROW_PATH =
  'M16.1716 10.9999L10.8076 5.63589L12.2218 4.22168L20 11.9999L12.2218 19.778L10.8076 18.3638L16.1716 12.9999H4V10.9999H16.1716Z';

export interface AnimatedButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

export const AnimatedButton = forwardRef<HTMLButtonElement, AnimatedButtonProps>(
  ({ children, className, type = 'button', ...props }, ref) => (
    <button ref={ref} type={type} className={clsx('nx-anim-btn', className)} {...props}>
      <svg viewBox="0 0 24 24" className="nx-arr-2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d={ARROW_PATH} />
      </svg>
      <span className="nx-anim-text">{children}</span>
      <span className="nx-circle" aria-hidden="true" />
      <svg viewBox="0 0 24 24" className="nx-arr-1" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d={ARROW_PATH} />
      </svg>
    </button>
  ),
);

AnimatedButton.displayName = 'AnimatedButton';
