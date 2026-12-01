'use client';

// NetAmplify Web — ImageComponent toolbar button (M5 composer editor).
//
// NEW (not in postiz): the M5 milestone names an image toolbar button; in
// postiz pictures enter through the uppy uploader (MultiMediaComponent /
// drag-drop), which NetAmplify's composer does not have. This button uses
// postiz's AComponent prompt pattern to ask for an image URL and inserts it
// with the ported insertImages() helper + the postiz EditorImage node
// (same sanitizer rule: only http(s) sources parse).

import { FC } from 'react';
import { insertImages } from './editor';

export const ImageComponent: FC<{
  editor: any;
  currentValue: string;
}> = ({ editor }) => {
  const mark = () => {
    const url = window.prompt('Image URL', '');
    if (!url) {
      return;
    }
    insertImages(editor, [{ path: url }]);
  };
  return (
    <div
      title="Insert Image"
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
          d="M2 4.66667C2 3.5621 2.89543 2.66667 4 2.66667H12C13.1046 2.66667 14 3.5621 14 4.66667V11.3333C14 12.4379 13.1046 13.3333 12 13.3333H4C2.89543 13.3333 2 12.4379 2 11.3333V4.66667ZM5.33333 7.33333C5.70152 7.33333 6 7.03486 6 6.66667C6 6.29848 5.70152 6 5.33333 6C4.96514 6 4.66667 6.29848 4.66667 6.66667C4.66667 7.03486 4.96514 7.33333 5.33333 7.33333ZM13.3333 10.6667L10.3333 7.66667L5 13H12C12.7364 13 13.3333 12.403 13.3333 11.6667V10.6667Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
