'use client';

// NetAmplify Web — ItalicText toolbar button (M5 composer editor).
//
// NEW (not in postiz): the M5 milestone names an italic button in the
// toolbar; postiz's toolbar has none (its platforms don't take italics), so
// this follows the exact postiz button pattern (bold.text.tsx/u.text.tsx):
// same classes, same SVG stroke style, unsetBold/unsetUnderline on toggle.

import { FC } from 'react';

export const ItalicText: FC<{
  editor: any;
  currentValue: string;
}> = ({ editor }) => {
  const mark = () => {
    editor?.commands?.unsetBold();
    editor?.commands?.unsetUnderline();
    editor?.commands?.toggleItalic();
    editor?.commands?.focus();
  };
  return (
    <div
      title="Italic Text"
      onClick={mark}
      className="select-none cursor-pointer rounded-[6px] mobile:rounded-[8px] w-[30px] h-[30px] mobile:w-[40px] mobile:h-[40px] bg-newColColor mobile:bg-newSettings flex justify-center items-center"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        className="mobile:w-[20px] mobile:h-[20px]"
        viewBox="0 0 16 16"
        fill="none"
      >
        <path
          d="M6.66602 13.3337H9.33268M8.66602 2.66699H5.99935M9.99935 2.66699H8.16602L5.99935 13.3337H4.16602"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
