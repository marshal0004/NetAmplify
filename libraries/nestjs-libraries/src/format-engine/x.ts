// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/format-engine/x.ts
// NetAmplify — X (Twitter) formatter (pure function).
//
// Per docs/02-SRS.md FR-011:
//   X: ≤280 chars; tags → #hashtags appended if room; URL counts as 23.
//
// Twitter counts URLs as 23 chars (t.co wrap), but we approximate by
// checking total UTF-16 length — the actual grapheme count is enforced
// by the adapter at publish time. We leave room for: title + body + url
// + hashtags.

import type { Formatter, FormatEnginePostCard, FormatEngineProfile, FormatEngineOptions, FormattedPost } from './types';
import { toHashtags, truncateWithEllipsis } from './truncation';
import { PLATFORM_CONFIG } from '../platforms/config';
import { stripHtmlValidation } from '@netamplify/helpers/utils/strip.html.validation';

const X_LIMIT = PLATFORM_CONFIG.TWITTER.charLimit; // 280
const X_URL_LENGTH = 23; // t.co wrap length per Twitter docs
const X_HASHTAG_PREFIX = '#';

/**
 * X is a plain-text platform — any HTML in the source fields (the web
 * composer's TipTap editor stores description as HTML like
 * `<p dir="auto">testing4</p>`) would otherwise be tweeted LITERALLY as
 * visible tags. Every text field that goes into a tweet body is
 * HTML-stripped to plain text here. Defense at the formatter layer, not
 * the UI layer: any producer (web composer, public API, PWA bot) that
 * stores HTML gets the same protection.
 */
const toPlainText = (s: string | undefined | null): string =>
  s ? stripHtmlValidation('none', s, false, true).replace(/\s+/g, ' ').trim() : '';

export const xFormatter: Formatter = (
  postCard: FormatEnginePostCard,
  _profile: FormatEngineProfile | null,
  options: FormatEngineOptions
): FormattedPost => {
  const hashtags = toHashtags(postCard.techStack);
  const hashtagsLine = hashtags.length > 0
    ? hashtags.map((t) => `${X_HASHTAG_PREFIX}${t}`).join(' ')
    : '';

  const url = postCard.repoUrl || postCard.liveUrl;

  // Reserve space for url (23 chars + 1 newline) + hashtags + newline
  const urlReserve = url ? X_URL_LENGTH + 1 : 0;
  const hashtagsReserve = hashtagsLine.length > 0 ? hashtagsLine.length + 1 : 0;
  const reserved = urlReserve + hashtagsReserve;

  if (reserved >= X_LIMIT) {
    // Reserved content alone exceeds the limit — return minimal
    return {
      title: '',
      body: truncateWithEllipsis('', X_LIMIT),
      url,
      hashtags: [],
      options: {
        ...(postCard.mediaUrls && postCard.mediaUrls.length > 0
          ? (/\.mp4($|\?)|\.mov($|\?)|\.webm($|\?)/i.test(postCard.mediaUrls[0])
              ? { videoUrl: postCard.mediaUrls[0] }
              : { imageUrl: postCard.mediaUrls[0] })
          : {}),
        ...(postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {}),
        ...options,
      },
      charCount: X_LIMIT,
      limit: X_LIMIT,
    };
  }

  // Available for title + body
  const available = X_LIMIT - reserved;
  // All text fields are HTML-stripped (see toPlainText): the web composer
  // stores description as TipTap HTML; X is plain-text and would otherwise
  // show literal <p dir="auto">…</p> tags in the tweet.
  const titleBody = `${toPlainText(postCard.title)}\n${toPlainText(postCard.summary)}\n${toPlainText(postCard.description)}`.trim();
  const truncatedBody = truncateWithEllipsis(titleBody, available);

  return {
    title: '', // X doesn't have a separate title field; everything in body
    body: truncatedBody,
    url,
    hashtags,
    // Merge the PostCard-derived imageUrl (default) with per-platform options
    // from the publish request (overrides). Previously this REPLACED options
    // with only { imageUrl }, dropping every UI-sent override.
    options: {
      // BUG FIX (missing attached image on X): the web composer saves
      // attachments as mediaUrls[] (array) with imageUrl = mediaUrls[0] —
      // but the publish worker's FormatEnginePostCard for NEW cards carries
      // only imageUrl when the first attachment IS the image; for legacy
      // cards mediaUrls may hold the ONLY copy. Previously this formatter
      // never looked at mediaUrls, so an attachment whose imageUrl was not
      // set (or was a video) never reached the adapter — the tweet went out
      // text-only. Surface the FIRST usable attachment as the adapter's
      // imageUrl/videoUrl so the API-first path uploads it with the tweet.
      ...(postCard.mediaUrls && postCard.mediaUrls.length > 0
        ? {
            // First entry that looks like a video takes videoUrl (adapter
            // prefers video); otherwise the first image becomes imageUrl.
            ...(/\.mp4($|\?)|\.mov($|\?)|\.webm($|\?)/i.test(postCard.mediaUrls[0])
              ? { videoUrl: postCard.mediaUrls[0] }
              : { imageUrl: postCard.mediaUrls[0] }),
          }
        : {}),
      ...(postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {}),
      ...options,
    },
    charCount: truncatedBody.length + reserved,
    limit: X_LIMIT,
  };
};
