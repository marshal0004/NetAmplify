'use client';

// NetAmplify Web — TipTap rich-text editor for the M5 composer.
//
// Ported from postiz
// apps/frontend/src/components/new-launch/editor.tsx (1416 lines) — the
// OnlyEditor tiptap setup (extensions, link validation, paste handling) and
// the Editor toolbar wrapper are postiz's. Postiz also has an
// EditorWrapper (multi-post threads via a zustand launch store) which
// NetAmplify's composer does not need (one description per PostCard) — see
// ADAPTATIONS.md "M5" for every cut:
//   - launch store (zustand) → props (value/onChange/chars info) from the
//     composer modal; EditorWrapper/multi-post threads/delay/reorder are not
//     ported (NetAmplify has a single description)
//   - mention extension + /integrations/mentions endpoint → dropped
//     (NetAmplify backend has no mentions API)
//   - uppy uploader / react-dropzone / Dashboard progress → dropped (no
//     media upload in the composer; the image button inserts by URL)
//   - emoji-picker-react → dropped (not in the M5 toolbar list)
//   - tooltips (data-tooltip-id) → native title in the button components
//   - Inline images are ALWAYS on: the M5 toolbar has an image button, so
//     EditorImage + Dropcursor + TrailingNode are always registered
//   - Added ItalicText/ImageComponent toolbar buttons (M5 requirement) in
//     the same postiz button pattern (italic.text.tsx / image.component.tsx)

import React, {
  FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
} from 'react';
import clsx from 'clsx';
import Link from '@tiptap/extension-link';
import {
  useEditor,
  EditorContent,
  Extension,
  Node,
} from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Text from '@tiptap/extension-text';
import Paragraph from '@tiptap/extension-paragraph';
import HardBreak from '@tiptap/extension-hard-break';
import Underline from '@tiptap/extension-underline';
import { History } from '@tiptap/extension-history';
import { BulletList, ListItem } from '@tiptap/extension-list';
import Heading from '@tiptap/extension-heading';
import { Dropcursor, Placeholder, TrailingNode } from '@tiptap/extensions';
import { Fragment, Slice } from '@tiptap/pm/model';
import { stripHtmlValidation } from '@/lib/strip-html.validation';
import { BoldText } from './bold.text';
import { UText } from './u.text';
import { ItalicText } from './italic.text';
import { AComponent } from './a.component';
import { Bullets } from './bullets.component';
import { HeadingComponent } from './heading.component';
import { ImageComponent } from './image.component';
import {
  InformationComponent,
  type CharIntegration,
} from './information.component';

const InterceptBoldShortcut = Extension.create({
  name: 'preventBoldWithUnderline',

  addKeyboardShortcuts() {
    return {
      'Mod-b': () => {
        // For example, toggle bold while removing underline
        this?.editor?.commands?.unsetUnderline();
        return this?.editor?.commands?.toggleBold();
      },
    };
  },
});

const InterceptUnderlineShortcut = Extension.create({
  name: 'preventUnderlineWithUnderline',

  addKeyboardShortcuts() {
    return {
      'Mod-u': () => {
        // For example, toggle bold while removing underline
        this?.editor?.commands?.unsetBold();
        return this?.editor?.commands?.toggleUnderline();
      },
    };
  },
});

const EditorImage = Node.create({
  name: 'image',
  group: 'block',
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
    };
  },

  // same rule as the server sanitizer, any other source is dropped on save
  parseHTML() {
    return [{ tag: 'img[src^="https://"], img[src^="http://"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', HTMLAttributes];
  },
});

export const insertImages = (
  editor: any,
  media: { path: string; alt?: string }[]
) => {
  if (!media.length) {
    return;
  }

  editor
    ?.chain()
    ?.focus()
    ?.insertContent(
      media.map((p) => ({
        type: 'image',
        attrs: { src: p.path, alt: p.alt },
      }))
    )
    ?.run();
};

export const Editor: FC<{
  // phones: the post that is being edited shows the toolbar
  active?: boolean;
  onActive?: () => void;
  toolBarEnd?: React.ReactNode;
  inlineImages?: boolean;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  placeholder?: string;
  // char-count props (postiz InformationComponent store reads → props)
  chars: Record<string, number>;
  totalChars?: number;
  isPicture?: boolean;
  selectedIntegrations: CharIntegration[];
  /** 'global' or the connection id of the preview in view */
  current: string;
  childButton?: React.ReactNode;
}> = (props) => {
  const {
    active,
    onActive,
    toolBarEnd,
    inlineImages = true,
    autoFocus,
    placeholder = 'Write something …',
    chars,
    totalChars,
    isPicture,
    selectedIntegrations,
    current,
    childButton,
  } = props;

  const editorRef = useRef<undefined | { editor: any }>(undefined);
  const [id] = useState(
    () => Math.random().toString(36).substring(2, 12)
  );

  const valueWithoutHtml = useMemo(() => {
    return stripHtmlValidation('normal', props.value || '', true);
  }, [props.value]);

  // phones: a tap on an empty part of the post starts typing in it
  const focusOnEmpty = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const control = (e.target as HTMLElement).closest(
      '.ProseMirror, .cursor-pointer, .group, .post-toolbar, button, input, aside, img, video'
    );
    if (
      !window.matchMedia('(max-width: 1025px)').matches ||
      editorRef?.current?.editor?.isFocused ||
      (control && e.currentTarget.contains(control))
    ) {
      return;
    }
    editorRef?.current?.editor?.commands?.focus('end');
  }, []);

  // phones: the toolbar of the edited post sits right above the on-screen keyboard
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) {
      return;
    }

    const update = () => {
      setKeyboard(
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      );
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [active]);

  return (
    <div
      className={clsx('flex flex-col gap-[20px] flex-1 min-w-0', 'flat-editor')}
      onClick={focusOnEmpty}
    >
      <div
        className={clsx(
          'relative flex-1 px-[12px] pt-[12px] pb-[12px] flex flex-col',
          // the composer has no cards on phones, the text lines up with the page
          'mobile:px-0 mobile:pb-0'
        )}
        id={id}
      >
        <div className="relative cursor-text flex flex-1 flex-col">
          {/* M12: toolbar moved ABOVE the editor as a distinct bar with a 1px
              bottom hairline (was below a collapsing flex-1 spacer, which made
              it butt into / overlap the editor text). On mobile it still
              floats fixed above the on-screen keyboard when the editor is
              active. nxEditor (.88/.92) is more opaque than Surface-2 so the
              editor + toolbar read as solid surfaces, not "fully transparent". */}
          <div
            className={clsx(
              'flex gap-[5px] mobile:gap-[4px] bg-nxEditor rounded-t-[10px] border-b border-nxBorder px-[10px] py-[6px] cursor-default',
              active
                ? clsx(
                    'post-toolbar mobile:fixed mobile:bottom-0 mobile:inset-x-0 mobile:items-center mobile:px-[16px] mobile:py-[12px] mobile:bg-nxEditor',
                    'mobile:z-[440]'
                  )
                : 'mobile:hidden'
            )}
            style={active && keyboard ? { bottom: keyboard } : undefined}
          >
            <UText editor={editorRef?.current?.editor} currentValue={props.value!} />
            <BoldText
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <ItalicText
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <AComponent
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <Bullets
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <HeadingComponent
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <ImageComponent
              editor={editorRef?.current?.editor}
              currentValue={props.value!}
            />
            <InformationComponent
              chars={chars}
              totalChars={valueWithoutHtml.length}
              totalAllowedChars={
                totalChars ??
                chars?.[current] ??
                selectedIntegrations
                  .map((p) => chars?.[p.id] || 0)
                  .filter((v) => v > 0)
                  .sort((a, b) => a - b)[0] ??
                0
              }
              isPicture={!!isPicture}
              text={valueWithoutHtml}
              current={current}
              selectedIntegrations={selectedIntegrations}
            />
            {toolBarEnd}
          </div>
          {/* editor below — flex-1 fills the area, own padding, solid nxEditor
              surface. Clicks on empty space focus the end (focusOnEmpty on the
              outer wrapper handles that); the old flex-1 spacer is dropped. */}
          <div
            onFocus={onActive}
            className={clsx(
              'px-[10px] pt-[10px] pb-[12px] bg-nxEditor rounded-b-[10px] flex-1 flex flex-col relative z-[99]',
              'mobile:px-0 mobile:pt-0',
              !active && 'mobile:text-textItemBlur'
            )}
          >
            <OnlyEditor
              value={props.value}
              inlineImages={inlineImages}
              placeholder={placeholder}
              onChange={props.onChange}
              autoFocus={autoFocus}
              ref={editorRef}
            />
          </div>
          <div className="mobile:hidden">{childButton}</div>
        </div>
      </div>
    </div>
  );
};

export const OnlyEditor = forwardRef<
  any,
  {
    inlineImages?: boolean;
    value: string;
    placeholder?: string;
    onChange: (value: string) => void;
    autoFocus?: boolean;
  }
>(({ inlineImages, value, placeholder, onChange, autoFocus }, ref) => {
  const editor = useEditor({
    extensions: [
      Document,
      Paragraph.configure({
        HTMLAttributes: {
          dir: 'auto',
        },
      }),
      Text,
      HardBreak,
      Underline,
      Bold,
      Italic,
      InterceptBoldShortcut,
      InterceptUnderlineShortcut,
      BulletList,
      ListItem,
      Placeholder.configure({
        placeholder: placeholder || 'Write something …',
        emptyEditorClass: 'is-editor-empty',
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        protocols: ['http', 'https'],
        isAllowedUri: (url, ctx) => {
          try {
            // prevent transforming plain emails like foo@bar.com into links
            const trimmed = String(url).trim();
            const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (emailPattern.test(trimmed)) {
              return false;
            }

            // construct URL
            const parsedUrl = url.includes(':')
              ? new URL(url)
              : new URL(`${ctx.defaultProtocol}://${url}`);

            // use default validation
            if (!ctx.defaultValidate(parsedUrl.href)) {
              return false;
            }

            // disallowed protocols
            const disallowedProtocols = ['ftp', 'file', 'mailto'];
            const protocol = parsedUrl.protocol.replace(':', '');

            if (disallowedProtocols.includes(protocol)) {
              return false;
            }

            // only allow protocols specified in ctx.protocols
            const allowedProtocols = ctx.protocols.map((p) =>
              typeof p === 'string' ? p : p.scheme
            );

            if (!allowedProtocols.includes(protocol)) {
              return false;
            }

            // all checks have passed
            return true;
          } catch {
            return false;
          }
        },
        shouldAutoLink: (url) => {
          try {
            // prevent auto-linking of plain emails like foo@bar.com
            const trimmed = String(url).trim();
            const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (emailPattern.test(trimmed)) {
              return false;
            }

            // construct URL
            const parsedUrl = url.includes(':')
              ? new URL(url)
              : new URL(`https://${url}`);

            // only auto-link if the domain is not in the disallowed list
            const disallowedDomains = [
              'example-no-autolink.com',
              'another-no-autolink.com',
            ];
            const domain = parsedUrl.hostname;

            return !disallowedDomains.includes(domain);
          } catch {
            return false;
          }
        },
      }),
      Heading.configure({
        levels: [1, 2, 3],
        HTMLAttributes: {
          dir: 'auto',
        },
      }),
      ...(inlineImages
        ? [
            EditorImage,
            Dropcursor.configure({
              color: 'var(--new-btn-primary)',
              width: 2,
            }),
            // a picture can't hold the cursor, keep a paragraph after a
            // trailing one so clicking below the content doesn't select it
            TrailingNode.configure({
              node: 'paragraph',
              notAfter: ['heading', 'bulletList'],
            }),
          ]
        : []),
      History.configure({
        depth: 100, // default is 100
        newGroupDelay: 100, // default is 500ms
      }),
    ],
    content: value || '',
    autofocus: autoFocus ? 'end' : false,
    shouldRerenderOnTransaction: true,
    immediatelyRender: false,
    editorProps: {
      // a blank line copied from code editors is a <br> between line divs (or
      // a div holding only a <br>), keep it as one empty paragraph
      transformPastedHTML: (html) =>
        html
          .replace(/<div[^>]*>\s*<br\s*\/?>\s*<\/div>/gi, '<p></p>')
          .replace(/(<\/div>)\s*<br\s*\/?>\s*(?=<div)/gi, '$1<p></p>'),
      handlePaste: (view, event, slice) => {
        // some apps (like Notion) keep the line breaks only in the plain text
        // and put bare newlines in the html, which pastes as a single line
        const text = event.clipboardData?.getData('text/plain') || '';
        let blocks = 0;
        let rich = false;
        slice.content.descendants((node) => {
          if (node.isTextblock) {
            blocks++;
          } else if (!node.isText || node.marks.length) {
            rich = true;
          }
        });
        if (
          !event.clipboardData?.files.length &&
          event.clipboardData?.getData('text/html') &&
          blocks <= 1 &&
          !rich &&
          text.split(/\r\n?|\n/).filter((line) => line.trim()).length > 1
        ) {
          return view.pasteText(text, event);
        }
        return false;
      },
      // the default parser merges consecutive newlines, which drops the
      // blank lines of pasted plain text; keep each one as an empty paragraph
      clipboardTextParser: (text, $context, _plain, view) => {
        const { schema } = view.state;
        const marks = $context.marks();
        return Slice.maxOpen(
          Fragment.from(
            text
              .split(/\r\n?|\n/)
              .map((line) =>
                schema.nodes.paragraph.create(
                  null,
                  line ? schema.text(line, marks) : undefined
                )
              )
          )
        );
      },
    },
    onUpdate: (innerProps) => {
      onChange?.(innerProps.editor.getHTML());
    },
  });

  useImperativeHandle(ref, () => ({
    editor,
  }));

  return <EditorContent editor={editor} />;
});

OnlyEditor.displayName = 'OnlyEditor';
