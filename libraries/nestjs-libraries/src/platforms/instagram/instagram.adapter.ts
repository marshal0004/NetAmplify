// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/instagram/instagram.adapter.ts
// NetAmplify — Instagram adapter (TRUE Standalone Instagram Business Login).
//
// Uses Instagram's OWN OAuth flow — NOT Facebook's. This means:
//   - Does NOT require linking IG to a Facebook Page
//   - Only requires a Professional (Business/Creator) IG account
//   - Uses INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET (separate from Facebook)
//   - Posts directly to the user's IG account feed
//
// This is the same approach Postiz uses for "Instagram (Standalone)".
//
// IMPORTANT: Instagram's authorize endpoint (www.instagram.com/oauth/authorize)
// REQUIRES an HTTPS redirect URI. http://localhost is rejected by Meta.
// To test locally, set PUBLIC_APP_URL to an HTTPS tunnel URL (e.g. ngrok).
//
// OAuth flow:
//   1. Browser → https://www.instagram.com/oauth/authorize?client_id=...&redirect_uri=...&scope=...
//   2. User authorizes on Instagram
//   3. Instagram → redirect_uri?code=...&state=...
//   4. Backend POSTs to https://api.instagram.com/oauth/access_token
//      → { access_token, user_id }   (user_id IS the IG account ID)
//   5. Backend exchanges short-lived → long-lived (60 days) via
//      https://graph.instagram.com/access_token?grant_type=ig_exchange_token
//   6. Backend fetches username via https://graph.instagram.com/v21.0/me?fields=id,username,account_type
//
// Publishing flow (two-step Content Publishing API on graph.instagram.com):
//   1. POST https://graph.instagram.com/v21.0/{ig-user-id}/media
//      → creates a media container (image_url + caption)
//   2. POST https://graph.instagram.com/v21.0/{ig-user-id}/media_publish?creation_id={container_id}
//      → publishes the container
//
// Instagram REQUIRES an image for every post (no text-only via API).
//
// IMPORTANT: The Content Publishing API endpoint host MUST match the OAuth
// login type. Instagram Login (standalone) → graph.instagram.com.
// Facebook Login → graph.facebook.com. Using the wrong host fails with
// error 190: "Invalid OAuth access token - Cannot parse access token".

import { Injectable, Inject, Logger } from '@nestjs/common';
import type {
  PlatformAdapter,
  PkcePair,
  OAuthTokens,
  PlatformIdentity,
  AdapterCredentials,
  FormattedPost,
  PublishResult,
} from '../adapter.interface';
import { PublishError } from '../adapter.interface';
import type { Platform } from '@prisma/client';
import { isVideoMedia, ensurePublicMediaUrl, resolveLocalUploadPath } from '../../services/uploads-dir';
import type { IStorageProvider } from '../../upload/storage.interface';
import { STORAGE_PROVIDER } from '../../upload/storage.interface';
import sharp from 'sharp';

// Instagram's own OAuth endpoints (NOT Facebook's). The authorize endpoint
// is www.instagram.com/oauth/authorize (aligned with postflare's
// instagram_standalone.ts); the token endpoint stays on api.instagram.com.
const IG_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const IG_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const IG_TOKEN_EXCHANGE_URL = 'https://graph.instagram.com/access_token';
// Long-lived token refresh endpoint (grant_type=ig_refresh_token). Aligned
// with postflare's instagram_standalone.refresh().
const IG_REFRESH_URL = 'https://graph.instagram.com/refresh_access_token';
const IG_PROFILE_URL = 'https://graph.instagram.com/v21.0/me';

// Content Publishing endpoints.
//
// Per Meta's official docs (https://developers.facebook.com/documentation/instagram-platform/content-publishing):
//   - Instagram API with Instagram Login (Business Login for Instagram / "standalone")
//     → Host URL: graph.instagram.com   → uses Instagram User access token
//   - Instagram API with Facebook Login
//     → Host URL: graph.facebook.com    → uses Facebook Page access token
//
// We use Instagram Login (standalone OAuth), so we MUST publish to
// graph.instagram.com. Using graph.facebook.com with an Instagram-Login
// token fails with error 190: "Invalid OAuth access token - Cannot
// parse access token" because the FB host cannot parse IG-Login tokens.
const IG_GRAPH_BASE = 'https://graph.instagram.com/v21.0';

// Instagram Business Login scopes (the new API — different from legacy
// instagram_basic / instagram_content_publish which are Facebook Login scopes).
// Aligned with postflare's instagram_standalone.ts scope set.
//
// instagram_business_basic             — read profile, username, account_type
// instagram_business_content_publish   — publish media containers
// instagram_business_manage_comments   — read + reply to comments
// instagram_business_manage_insights   — read account + media insights
//
// These MUST be enabled in the Meta dashboard under
// Instagram API → Permissions & Features.
const IG_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
  'instagram_business_manage_insights',
];

export interface InstagramCredentials extends AdapterCredentials {
  /** Instagram access token (from IG Standalone OAuth — NOT FB OAuth) */
  accessToken: string;
  /** Instagram Business/Creator account ID (numeric — returned by IG OAuth as user_id) */
  igUserId?: string;
  /** Instagram username (for display) */
  username?: string;
}

@Injectable()
export class InstagramAdapter implements PlatformAdapter {
  readonly platform: Platform = 'INSTAGRAM';
  readonly name = 'Instagram';
  readonly toolTip = 'Connect your Instagram account (Standalone — no FB Page needed)';
  readonly kind = 'OAUTH' as const;

  private readonly logger = new Logger(InstagramAdapter.name);

  constructor(
    @Inject(STORAGE_PROVIDER) private readonly _storage: IStorageProvider,
  ) {}

  /**
   * Returns true when INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET are set.
   * We do NOT fall back to FACEBOOK_APP_* here — that would silently
   * enable the broken Facebook-OAuth flow that requires IG-to-FB-Page
   * linking. Fail loud instead of falling back to a broken flow.
   */
  configured(): boolean {
    return Boolean(
      process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET,
    );
  }

  /**
   * Build the Instagram Standalone OAuth URL.
   *
   * Hits Instagram's own authorize endpoint (api.instagram.com), NOT
   * Facebook's. This is what gives us a true Instagram access token
   * + user_id (IG account ID) directly — no FB Page linking required.
   *
   * Instagram OAuth does NOT use PKCE — uses server-side secret instead.
   * We accept the pkce parameter for interface compatibility but ignore it.
   *
   * REQUIRES the redirect_uri to be HTTPS. http://localhost is rejected
   * by Meta. Set PUBLIC_APP_URL to an HTTPS URL (e.g. ngrok tunnel) for
   * local development.
   */
  getAuthUrl(_pkce: PkcePair, state: string, redirectUri: string): string {
    const appId = process.env.INSTAGRAM_APP_ID;
    if (!appId) {
      throw new Error(
        'Instagram adapter not configured (missing INSTAGRAM_APP_ID). ' +
          'Add INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET to .env. ' +
          'Use the Instagram App ID from your Meta dashboard ' +
          '(NOT the Facebook App ID).',
      );
    }
    if (!redirectUri.startsWith('https://')) {
      throw new Error(
        `Instagram Standalone OAuth requires an HTTPS redirect URI. ` +
          `Got: ${redirectUri}. Set PUBLIC_APP_URL to an HTTPS URL ` +
          `(e.g. https://your-tunnel.ngrok-free.app) and restart the backend.`,
      );
    }
    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      state,
      scope: IG_SCOPES.join(','),
      response_type: 'code',
    });
    return `${IG_AUTHORIZE_URL}?${params.toString()}`;
  }

  /**
   * Exchange the authorization code for an Instagram access token.
   *
   * Uses Instagram's OWN token endpoint (api.instagram.com/oauth/access_token),
   * NOT Facebook's. The response includes `user_id` — the IG account ID
   * directly. No FB Pages discovery needed.
   *
   * Then exchanges the short-lived token (1 hour) for a long-lived one
   * (60 days) via graph.instagram.com/access_token.
   */
  async exchangeCode(
    code: string,
    _pkce: PkcePair,
    redirectUri: string,
  ): Promise<OAuthTokens> {
    const appId = process.env.INSTAGRAM_APP_ID;
    const appSecret = process.env.INSTAGRAM_APP_SECRET;
    if (!appId || !appSecret) {
      throw new PublishError(
        'AUTH',
        'Instagram adapter not configured (missing INSTAGRAM_APP_ID or INSTAGRAM_APP_SECRET)',
      );
    }

    // Step 1: Exchange code for short-lived token + IG user_id.
    // Instagram appends "#_" to the auth code in the redirect; strip it or
    // the token exchange fails with "Invalid grant_type". (Aligned with
    // postflare's instagram_standalone callback: code.replace(/#_$/, "").)
    const cleanCode = code.replace(/#_$/, '');
    const tokenResp = await fetch(IG_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: cleanCode,
      }).toString(),
    });

    if (!tokenResp.ok) {
      const text = await tokenResp.text();
      throw new PublishError(
        'AUTH',
        `Instagram code exchange failed (${tokenResp.status}): ${text}`,
      );
    }

    // Meta's token endpoint returns either a flat object ({ access_token,
    // user_id, expires_in }) or, in newer responses, a wrapped
    // { data: [{ access_token, user_id }] }. Handle both (aligned with
    // postflare's instagram_standalone callback:
    // short.access_token ?? short.data?.[0]?.access_token).
    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      user_id?: string;
      expires_in?: number;
      token_type?: string;
      data?: Array<{ access_token?: string; user_id?: string; expires_in?: number }>;
    };

    const shortAccessToken = tokenData.access_token ?? tokenData.data?.[0]?.access_token;
    const igUserIdFromToken = tokenData.user_id ?? tokenData.data?.[0]?.user_id;
    const shortExpiresIn = tokenData.expires_in ?? tokenData.data?.[0]?.expires_in;

    if (!shortAccessToken) {
      throw new PublishError('AUTH', 'Instagram returned no access_token');
    }
    if (!igUserIdFromToken) {
      // This should never happen with Instagram's own OAuth endpoint.
      // If it does, the app is misconfigured (using FB OAuth instead of IG).
      throw new PublishError(
        'AUTH',
        'Instagram returned no user_id — the OAuth endpoint may be ' +
          'misconfigured. Ensure you are hitting api.instagram.com/oauth ' +
          '(not facebook.com/dialog/oauth).',
      );
    }

    // Step 2: Exchange short-lived → long-lived (60 days).
    // This uses graph.instagram.com (Instagram's graph endpoint), NOT
    // graph.facebook.com. The grant_type is ig_exchange_token.
    const longLivedUrl = new URL(IG_TOKEN_EXCHANGE_URL);
    longLivedUrl.searchParams.set('grant_type', 'ig_exchange_token');
    longLivedUrl.searchParams.set('client_secret', appSecret);
    longLivedUrl.searchParams.set('access_token', shortAccessToken);

    const longLivedResp = await fetch(longLivedUrl.toString()).catch(
      () => null,
    );

    if (longLivedResp && longLivedResp.ok) {
      const longLived = (await longLivedResp.json()) as {
        access_token?: string;
        token_type?: string;
        expires_in?: number;
      };
      if (longLived.access_token) {
        return {
          accessToken: longLived.access_token,
          expiresAt: longLived.expires_in
            ? Math.floor(Date.now() / 1000) + longLived.expires_in
            : Math.floor(Date.now() / 1000) + 60 * 24 * 3600,
          scopes: IG_SCOPES,
        };
      }
    }

    // Fallback: short-lived token (1 hour — enough for testing)
    return {
      accessToken: shortAccessToken,
      expiresAt: shortExpiresIn
        ? Math.floor(Date.now() / 1000) + shortExpiresIn
        : Math.floor(Date.now() / 1000) + 3600,
      scopes: IG_SCOPES,
    };
  }

  /**
   * Fetch the Instagram user's identity (username + account_type).
   *
   * Uses graph.instagram.com/v21.0/me (Instagram's graph endpoint), NOT
   * graph.facebook.com. The access token from IG Standalone OAuth works
   * with this endpoint directly — no FB Pages discovery needed.
   *
   * The IG account ID is fetched from /me (returns the same value as
   * the user_id from the token exchange — they are equivalent).
   */
  async getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity> {
    // Fetch the same field set as postflare's instagram_standalone /me call.
    // user_id is the IG account id used by the Content Publishing endpoints
    // (/{ig-user-id}/media); id is the app-scoped user id. We prefer user_id
    // for publish compatibility, falling back to id.
    const fields = 'user_id,id,username,name,profile_picture_url,account_type';
    const profileResp = await fetch(
      `${IG_PROFILE_URL}?fields=${fields}&access_token=${encodeURIComponent(tokens.accessToken)}`,
    );

    if (profileResp.status === 401) {
      throw new PublishError('AUTH', 'Instagram access token invalid or expired');
    }
    if (!profileResp.ok) {
      const text = await profileResp.text();
      throw new PublishError(
        'NETWORK',
        `Instagram /me failed (${profileResp.status}): ${text}`,
      );
    }

    const profile = (await profileResp.json()) as {
      id?: string;
      user_id?: string;
      username?: string;
      name?: string;
      profile_picture_url?: string;
      account_type?: string;
    };

    // Prefer user_id (IG account id used by /media publish endpoints),
    // fall back to id (app-scoped user id). postflare does the same
    // (user.user_id ?? user.id).
    const accountId = profile.user_id ?? profile.id;
    if (!accountId) {
      throw new PublishError('NETWORK', 'Instagram /me returned no id');
    }

    const username = profile.username
      ? `@${profile.username}`
      : `IG account ${accountId}`;

    // Surface a clear error if the IG account is personal (cannot post via API)
    if (profile.account_type && profile.account_type === 'PERSONAL') {
      throw new PublishError(
        'VALIDATION',
        `Instagram account "${profile.username}" is a PERSONAL account. ` +
          `Convert it to a Business or Creator account in the Instagram app ` +
          `(Settings → Account type and tools → Switch to professional account) ` +
          `to enable posting via the API.`,
      );
    }

    return {
      id: accountId,
      username,
    };
  }

  /**
   * Refresh a long-lived Instagram access token.
   *
   * Long-lived IG tokens (from ig_exchange_token) last 60 days and can be
   * refreshed as long as they have not expired. The refresh endpoint returns
   * a NEW token with a fresh 60-day window; the old token is invalidated.
   *
   * Called by the publish worker before publish if the token expires within
   * the next 24h (proactive refresh avoids mid-publish AUTH failures).
   *
   * Aligned with postflare's instagram_standalone.refresh() — same endpoint
   * (graph.instagram.com/refresh_access_token) + grant_type=ig_refresh_token.
   */
  async refresh(tokens: OAuthTokens): Promise<OAuthTokens> {
    if (!tokens.accessToken) {
      throw new PublishError('AUTH', 'Cannot refresh: no access token present');
    }
    const refreshUrl = new URL(IG_REFRESH_URL);
    refreshUrl.searchParams.set('grant_type', 'ig_refresh_token');
    refreshUrl.searchParams.set('access_token', tokens.accessToken);

    const resp = await fetch(refreshUrl.toString());
    if (resp.status === 401) {
      throw new PublishError(
        'AUTH',
        'Instagram token expired past refresh window — user must reconnect',
      );
    }
    if (!resp.ok) {
      const text = await resp.text();
      throw new PublishError(
        'NETWORK',
        `Instagram token refresh failed (${resp.status}): ${text}`,
      );
    }
    const data = (await resp.json()) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
    };
    if (!data.access_token) {
      throw new PublishError('NETWORK', 'Instagram refresh returned no access_token');
    }
    return {
      accessToken: data.access_token,
      expiresAt: data.expires_in
        ? Math.floor(Date.now() / 1000) + data.expires_in
        : Math.floor(Date.now() / 1000) + 60 * 24 * 3600,
      scopes: tokens.scopes ?? IG_SCOPES,
    };
  }

  /**
   * Refresh the stored Instagram credentials if the long-lived access token
   * is near expiry. Implements PlatformAdapter.refreshCredentials — called by
   * the publish worker before publish() so the token is always fresh.
   *
   * Long-lived IG tokens last 60 days + can be refreshed as long as they have
   * not expired. We refresh proactively when <24h remain (avoids mid-publish
   * AUTH failures). Returns the SAME blob reference when no refresh is needed
   * (the worker skips re-encrypt + persist on reference equality). Preserves
   * igUserId / username / memberId / userId so the worker can persist directly.
   *
   * Throws AUTH if the token is past the refresh window (user must reconnect).
   */
  async refreshCredentials(credentials: AdapterCredentials): Promise<AdapterCredentials> {
    // The stored blob is the OAuthTokens shape augmented with the identity
    // fields saveOAuthConnection writes (memberId, userId) — type it richly
    // here so we can read expiresAt / scopes without `as` at every use site.
    const creds = credentials as InstagramCredentials & {
      expiresAt?: number;
      scopes?: string[];
      refreshToken?: string;
      memberId?: string;
      userId?: string;
    };
    if (!creds.accessToken) {
      throw new PublishError('AUTH', 'Cannot refresh Instagram token: no access token');
    }
    // No expiresAt stored (older connection) — assume still valid, don't refresh.
    // publish() will throw AUTH if it's actually expired; the worker then marks
    // the connection REVOKED so the user reconnects.
    if (!creds.expiresAt) {
      return credentials;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    // Refresh when <24h remain. 60-day tokens refreshed daily is cheap + safe.
    if (creds.expiresAt - nowSec > 24 * 3600) {
      return credentials; // still valid — no refresh, no persist round-trip
    }
    // Token expired or expiring soon — refresh via the existing refresh() logic.
    const refreshed = await this.refresh({
      accessToken: creds.accessToken,
      expiresAt: creds.expiresAt,
      scopes: creds.scopes,
    });
    // Preserve non-token fields (igUserId, username, memberId, userId).
    return {
      ...creds,
      accessToken: refreshed.accessToken,
      expiresAt: refreshed.expiresAt,
      scopes: refreshed.scopes ?? creds.scopes,
    };
  }

  /**
   * Publish a post to Instagram via the two-step Content Publishing API.
   *
   * Step 1: POST /{ig-user-id}/media — create media container
   *   Required: image_url (IG posts MUST have media)
   *   Optional: caption (the post text)
   *
   * Step 2: POST /{ig-user-id}/media_publish?creation_id={container_id}
   *   This publishes the container — makes it live on Instagram
   *
   * The IG user ID is stored in credentials as 'igUserId', 'userId', or
   * 'memberId'. The saveOAuthConnection() in connections.service.ts stores
   * identity.id as both 'memberId' and 'userId', so we check all three
   * keys for backwards-compatibility.
   */
  async publish(
    credentials: AdapterCredentials,
    formatted: FormattedPost,
  ): Promise<PublishResult> {
    const creds = credentials as InstagramCredentials;
    if (!creds.accessToken) {
      throw new PublishError(
        'AUTH',
        'Instagram access token missing — user must reconnect',
      );
    }

    // The IG user ID is stored under igUserId, userId, or memberId
    // (saveOAuthConnection stores identity.id as both userId and memberId).
    const igUserId =
      (creds.igUserId as string | undefined) ||
      (creds.userId as string | undefined) ||
      (creds.memberId as string | undefined) ||
      '';
    if (!igUserId) {
      throw new PublishError(
        'AUTH',
        'Instagram account ID missing from credentials — user must reconnect',
      );
    }

    // Get media URL from options — IG REQUIRES media (image or video).
    // The PostCard stores a single `imageUrl` that holds both; detect the
    // type from the URL extension to choose the correct Graph API flow.
    const rawMediaUrl = formatted.options?.imageUrl as string | undefined;
    if (!rawMediaUrl) {
      throw new PublishError(
        'VALIDATION',
        'Instagram posts require media (image or video). Upload an image or video in the PostCard editor.',
      );
    }
    const isVideo = isVideoMedia(rawMediaUrl);

    // Instagram's servers MUST be able to fetch the media URL over the public
    // internet (the Graph API is URL-only — unlike YouTube/X, we cannot upload
    // bytes directly). Rewrite localhost → PUBLIC_APP_URL (ngrok HTTPS).
    // If PUBLIC_APP_URL is unset, throw a clear error — IG publishing cannot
    // work without a publicly-fetchable URL.
    const mediaUrl = await ensurePublicMediaUrl(rawMediaUrl);

    // Instagram media aspect-ratio guards (error 36003).
    //
    // Meta's Content Publishing API rejects feed images whose width/height ratio
    // is outside 0.8 (4:5) → 1.91:1 with HTTP 400 code 36003 ("The aspect ratio
    // is not supported"). This was the exact failure in the backend logs: a wide
    // banner image was sent as-is and IG rejected it. Postiz + Postflare do NOT
    // normalize — they surface the rejection as a permanent failure. We instead
    // fetch the image, letterbox-pad it onto a valid-ratio canvas with sharp,
    // re-upload the padded bytes via the storage provider (S3/Supabase → public
    // HTTPS Meta can fetch; local → UPLOADS_DIR + PUBLIC_APP_URL), and send THAT
    // URL — so the publish succeeds and the full image is preserved (no cropping).
    //
    // ERROR PROPAGATION (the previous bug): normalizeInstagramImage used to
    // swallow fetch/sharp/upload errors and return null, which made this caller
    // fall back to the ORIGINAL out-of-ratio URL → IG rejected it with 36003.
    // It now throws PublishError('VALIDATION', ...) on any failure (only
    // returning null when the image is ALREADY in range). We do NOT catch it
    // here — the throw propagates through publish() and the worker marks the
    // target FAILED with the human-readable message. The out-of-ratio original
    // is NEVER silently sent to IG again.
    //
    // Videos (REELS) follow Meta's documented reel spec, NOT the feed-image
    // 0.8–1.91 range. Per Meta's IG User Media reference
    // (developers.facebook.com, media_type=REELS):
    //   aspect ratio between 0.01:1 and 10:1 — 9:16 (0.5625) is the
    //   RECOMMENDED format ("we recommend 9:16 to avoid cropping or blank
    //   space"), and every vertical reel (9:16, 4:5) + landscape video is
    //   valid. The previous 0.8–1.78 guard was wrong: it copied the FEED
    //   IMAGE 4:5→1.78 rules and rejected the exact 9:16 reels Meta
    //   recommends — the root cause of the backend-log VALIDATION failures
    //   ("the provided video is 0.563:1 and cannot be published"). Postiz +
    //   postflare do NOT ratio-gate videos at all (postiz maps Meta's 2207009/
    //   36003 rejections to a human-readable permanent error instead); we keep
    //   a guard but only against Meta's documented reel extremes so a hopeless
    //   video fails fast (before the container create + transcode poll)
    //   instead of burning a container slot (400/24h cap) on a certain ERROR.
    let publishMediaUrl = mediaUrl;
    if (!isVideo) {
      const normalized = await normalizeInstagramImage(mediaUrl, this._storage);
      if (normalized) {
        publishMediaUrl = normalized;
        this.logger.log(`Padded IG image to a supported aspect ratio → ${normalized}`);
      }
    } else {
      // REELS video spec guard — reject before wasting a /media create + 60s
      // transcode poll that ends in ERROR. readVideoDimensions returns null
      // when dimensions cannot be determined (don't block in that case —
      // postiz/postflare send unvalidated, Meta judges).
      const videoDimensions = await readVideoDimensions(mediaUrl, this.logger);
      if (videoDimensions !== null) {
        const { width, height } = videoDimensions;
        const ratio = width / height;
        // Meta reel spec: aspect ratio 0.01:1 → 10:1, max 1920 horizontal px.
        const IG_REEL_MIN_RATIO = 0.01;
        const IG_REEL_MAX_RATIO = 10;
        const IG_REEL_MAX_WIDTH = 1920;
        if (ratio < IG_REEL_MIN_RATIO || ratio > IG_REEL_MAX_RATIO) {
          throw new PublishError(
            'VALIDATION',
            `Instagram REELS requires an aspect ratio between 0.01:1 and 10:1 ` +
              `(9:16 vertical is recommended); the provided video is ` +
              `${width}x${height}px (${ratio.toFixed(3)}:1) and cannot be published. ` +
              `Re-encode the video to fit (e.g. \`ffmpeg -i in.mp4 -vf "scale=1080:-2" ` +
              `-c:v libx264 -crf 23 out.mp4\` for 9:16).`,
          );
        }
        if (width > IG_REEL_MAX_WIDTH) {
          throw new PublishError(
            'VALIDATION',
            `Instagram REELS allows a maximum of ${IG_REEL_MAX_WIDTH} horizontal ` +
              `pixels; the provided video is ${width}x${height}px. Downscale it ` +
              `(e.g. \`ffmpeg -i in.mp4 -vf "scale=1920:-2" -c:v libx264 -crf 23 out.mp4\`).`,
          );
        }
      } else {
        this.logger.warn(
          `Could not determine IG REELS video dimensions for ${mediaUrl} — ` +
            `sending the video as-is. Meta may reject it if it falls outside the ` +
            `reel spec (aspect ratio 0.01:1–10:1, max 1920px wide, 3s–15min, ` +
            `≤300MB, H.264/HEVC MP4/MOV).`,
        );
      }
    }

    // Build caption.
    //
    // Per-platform override: formatted.options.caption (set by the
    // PublishPage per-platform options panel) replaces the Format Engine's
    // auto-built caption (title + body + url + hashtags). Falls back to the
    // auto caption when the user didn't set one. Capped at IG's 2200-char
    // caption limit (PLATFORM_CONFIG.INSTAGRAM.charLimit).
    const IG_CAPTION_LIMIT = 2200;
    const optCaption = formatted.options?.caption;
    let caption: string;
    if (typeof optCaption === 'string' && optCaption.trim().length > 0) {
      caption =
        optCaption.length > IG_CAPTION_LIMIT
          ? optCaption.slice(0, IG_CAPTION_LIMIT - 1) + '…'
          : optCaption;
    } else {
      const tagsLine =
        formatted.hashtags && formatted.hashtags.length > 0
          ? `\n${formatted.hashtags.map((t) => `#${t}`).join(' ')}`
          : '';
      const urlLine = formatted.url ? `\n${formatted.url}` : '';
      const built = `${formatted.title}\n\n${formatted.body}${urlLine}${tagsLine}`;
      caption =
        built.length > IG_CAPTION_LIMIT ? built.slice(0, IG_CAPTION_LIMIT - 1) + '…' : built;
    }

    // Step 1: Create the media container.
    //   image:  { image_url, caption, access_token }
    //   video:  { media_type: 'REELS', video_url, caption, access_token }
    //
    // IMPORTANT: Meta DEPRECATED media_type='VIDEO' for the Content Publishing
    // API — the Graph API now rejects it with HTTP 400 + error_subcode 2207067
    // ("media_type 'VIDEO' has been removed ... use 'REELS' media_type"). Videos
    // MUST be published as REELS (≤90s, ≤100MB, H.264 mp4 recommended). Using
    // 'VIDEO' was the root cause of the Instagram publish failures — the 400
    // was then misclassified as NETWORK (retryable) so the worker retried 3×
    // and left the target stuck in PUBLISHING.
    const createBody = new URLSearchParams({
      caption,
      access_token: creds.accessToken,
      ...(isVideo
        ? { media_type: 'REELS', video_url: publishMediaUrl }
        : { image_url: publishMediaUrl }),
    });

    const createResp = await fetch(`${IG_GRAPH_BASE}/${igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: createBody.toString(),
    });

    if (createResp.status === 401) {
      throw new PublishError('AUTH', 'Instagram access token expired — user must reconnect');
    }
    if (createResp.status === 403) {
      const text = await createResp.text();
      throw new PublishError(
        'AUTH',
        `Instagram permission denied: ${text}. ` +
          `App may need instagram_business_content_publish review ` +
          `or the IG account is not Business/Creator.`,
      );
    }
    if (createResp.status === 429) {
      throw new PublishError('RATE', 'Instagram rate-limited — try again later');
    }
    // 4xx (other than 401/403/429) = a permanent content/parameter rejection
    // (deprecated media_type, bad image_url, unsupported format, etc.) — do NOT
    // retry. Classifying these as NETWORK (retryable) was why the deprecated-VIDEO
    // 400 retried 3× then left the target stuck in PUBLISHING. Only 5xx is
    // transient + retryable.
    if (createResp.status >= 400 && createResp.status < 500) {
      const text = await createResp.text();
      throw new PublishError(
        'VALIDATION',
        `Instagram /media create rejected (${createResp.status}): ${text}`,
      );
    }
    if (!createResp.ok) {
      const text = await createResp.text();
      throw new PublishError(
        'NETWORK',
        `Instagram /media create failed (${createResp.status}): ${text}`,
      );
    }

    const createData = (await createResp.json()) as {
      id?: string;
      error?: { message: string };
    };
    if (createData.error) {
      throw new PublishError('VALIDATION', `Instagram rejected media: ${createData.error.message}`);
    }
    if (!createData.id) {
      throw new PublishError('NETWORK', 'Instagram returned no container id');
    }

    const containerId = createData.id;

    // Step 2: Wait for processing, then publish.
    //   image: 3s is enough (Meta downloads + processes the image quickly).
    //   video: poll GET /{containerId}?fields=status_code until FINISHED
    //          (videos take 10-60s to transcode). Fail on ERROR. Without this
    //          poll, media_publish fails with "Media is still processing" for
    //          any video larger than a few MB.
    if (isVideo) {
      await waitForIgVideoContainer(containerId, creds.accessToken);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    const publishBody = new URLSearchParams({
      creation_id: containerId,
      access_token: creds.accessToken,
    });

    const publishResp = await fetch(`${IG_GRAPH_BASE}/${igUserId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: publishBody.toString(),
    });

    if (publishResp.status === 401) {
      throw new PublishError('AUTH', 'Instagram access token expired during publish');
    }
    if (publishResp.status === 429) {
      throw new PublishError('RATE', 'Instagram rate-limited during publish — try again later');
    }
    // 4xx (other than 401/429) = permanent content/parameter rejection — do NOT retry.
    if (publishResp.status >= 400 && publishResp.status < 500) {
      const text = await publishResp.text();
      throw new PublishError(
        'VALIDATION',
        `Instagram /media_publish rejected (${publishResp.status}): ${text}`,
      );
    }
    if (!publishResp.ok) {
      const text = await publishResp.text();
      throw new PublishError(
        'NETWORK',
        `Instagram /media_publish failed (${publishResp.status}): ${text}`,
      );
    }

    const publishData = (await publishResp.json()) as {
      id?: string;
      error?: { message: string };
    };
    if (publishData.error) {
      throw new PublishError('VALIDATION', `Instagram publish rejected: ${publishData.error.message}`);
    }
    if (!publishData.id) {
      throw new PublishError('NETWORK', 'Instagram returned no post id');
    }

    // Fetch the real permalink for the published media so the UI's "View Post"
    // button opens the actual post on instagram.com — NOT the homepage.
    // Meta exposes the permalink via GET /{mediaId}?fields=permalink (postiz +
    // postflare do the same in their igPermalink helpers). Falls back to the
    // user's profile URL (still better than the bare homepage) when the
    // permalink isn't returned yet (rare race right after media_publish).
    const permalink = await fetchInstagramPermalink(
      publishData.id,
      creds.accessToken,
      creds.username,
    );

    return {
      id: publishData.id,
      url: permalink,
    };
  }
}

/**
 * Poll an Instagram VIDEO container's `status_code` until FINISHED.
 *
 * Video containers take longer to process than images — Meta must download +
 * transcode the video before `media_publish` will succeed. Polls
 * GET /{containerId}?fields=status_code every 5s (up to 120s). Throws:
 *   - VALIDATION if status === 'ERROR' (the video may be in an unsupported
 *     format or exceed IG's reel limits: ≤60s duration, ≤100MB).
 *   - NETWORK on timeout (120s) — the caller (BullMQ worker) retries 3×.
 */
async function waitForIgVideoContainer(
  containerId: string,
  accessToken: string,
): Promise<void> {
  const maxAttempts = 24; // 24 × 5s = 120s ceiling
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    let resp: Response;
    try {
      resp = await fetch(
        `${IG_GRAPH_BASE}/${containerId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`,
      );
    } catch {
      // Transient network error — keep polling (don't fail the whole publish
      // on a single flaky GET).
      continue;
    }
    if (!resp.ok) continue;
    const data = (await resp.json().catch(() => ({}))) as { status_code?: string };
    const status = data.status_code;
    if (status === 'FINISHED') return;
    if (status === 'ERROR') {
      throw new PublishError(
        'VALIDATION',
        'Instagram video processing failed (Meta returned status_code=ERROR). ' +
          'Two common causes — check both:\n' +
          '  1. The video exceeds IG reel limits: ≤60s duration, ≤100MB, H.264 mp4 ' +
          '(re-encode with `ffmpeg -i in.mp4 -t 60 -c:v libx264 -crf 23 out.mp4`).\n' +
          '  2. Meta servers could NOT fetch the video from your PUBLIC_APP_URL tunnel. ' +
          'Open the rewritten media URL in an incognito window — if it 404s or shows an ' +
          'ngrok "Visit Site" interstitial, Meta hits the same. Fix: ensure the ngrok ' +
          'tunnel points at the backend (:3000) and /uploads/<filename> is served ' +
          '(express.static in main.ts), and PUBLIC_APP_URL in .env matches the tunnel.',
      );
    }
    // IN_PROGRESS / IN_QUEUED / undefined → keep polling.
  }
  throw new PublishError(
    'NETWORK',
    'Instagram video processing timed out after 120s — retry the publish.',
  );
}

/**
 * Rewrite a localhost URL to use PUBLIC_APP_URL (typically ngrok HTTPS).
 *
 * Meta's servers (Facebook Graph API + Instagram Graph API) must be able to
 * fetch image URLs over the public internet. Localhost URLs (e.g.
 * http://localhost:3000/uploads/xxx.jpg) are unreachable from Meta's cloud
 * and cause publish failures:
 *   - Facebook: error 324 "Missing or invalid image file"
 *   - Instagram: error 2207003 "Timeout — media download took too long"
 *
 * This function:
 *   1. If the URL does NOT contain "localhost" → returns it unchanged.
 *   2. If the URL contains "localhost" AND PUBLIC_APP_URL is set →
 *      returns a new URL with the path preserved but the host replaced.
 *   3. If the URL contains "localhost" AND PUBLIC_APP_URL is NOT set →
 *      throws a PublishError with a clear message.
 *
 * Examples:
 *   rewriteLocalhostUrlForMeta('http://localhost:3000/uploads/abc.jpg')
 *     → 'https://abc-xyz.ngrok-free.app/uploads/abc.jpg'
 *       (when PUBLIC_APP_URL=https://abc-xyz.ngrok-free.app)
 *
 *   rewriteLocalhostUrlForMeta('https://example.com/image.jpg')
 *     → 'https://example.com/image.jpg' (unchanged)
 *
 * Exported for unit testing.
 */
export function rewriteLocalhostUrlForMeta(url: string): string {
  // Relative URL ("/uploads/<filename>") — the upload controller stores these
  // so media renders on any origin in the browser. Meta's servers cannot fetch
  // a relative URL, so resolve it against PUBLIC_APP_URL (the publicly-reachable
  // origin of the backend). Without PUBLIC_APP_URL, IG/Threads publishing cannot
  // work — fail loud with a clear message instead of a silent Meta timeout.
  if (url.startsWith('/')) {
    const publicAppUrl = process.env.PUBLIC_APP_URL;
    if (!publicAppUrl) {
      throw new PublishError(
        'VALIDATION',
        `Instagram cannot fetch media from a relative URL ("${url}") without a ` +
          `public backend origin. Set PUBLIC_APP_URL in .env to an HTTPS URL ` +
          `(e.g. an ngrok tunnel) so Meta's servers can download the media.`,
      );
    }
    try {
      const publicParsed = new URL(publicAppUrl);
      return `${publicParsed.protocol}//${publicParsed.host}${url}`;
    } catch {
      throw new PublishError(
        'VALIDATION',
        `Cannot parse PUBLIC_APP_URL ("${publicAppUrl}") — ensure it is a valid URL.`,
      );
    }
  }

  if (!url.includes('localhost') && !url.includes('127.0.0.1')) {
    return url;
  }

  const publicAppUrl = process.env.PUBLIC_APP_URL;
  if (!publicAppUrl) {
    throw new PublishError(
      'VALIDATION',
      `Instagram cannot fetch image from localhost URL: ${url}. ` +
        `Set PUBLIC_APP_URL in .env to an HTTPS tunnel URL (e.g. ngrok) ` +
        `so Meta's servers can download the image.`,
    );
  }

  try {
    const parsed = new URL(url);
    const publicParsed = new URL(publicAppUrl);
    // Preserve the path + query, replace the host/protocol with PUBLIC_APP_URL
    const rewritten = `${publicParsed.protocol}//${publicParsed.host}${parsed.pathname}${parsed.search}`;
    return rewritten;
  } catch {
    throw new PublishError(
      'VALIDATION',
      `Cannot parse image URL: ${url}. Ensure it is a valid URL.`,
    );
  }
}

/**
 * Fetch the published Instagram media's permalink (the instagram.com/p/... URL).
 *
 * Meta exposes it via GET /v21.0/{mediaId}?fields=permalink. Called right after
 * media_publish succeeds so the worker stores the real post URL on
 * PostTarget.platformPostUrl — the UI's "View Post" button opens it. Mirrors
 * postiz's igPermalink + postflare's igPermalink helpers.
 *
 * Returns the profile URL `https://www.instagram.com/{username}/` (still
 * better than the bare homepage) when the permalink isn't returned yet — a
 * rare race right after media_publish — or when the call fails.
 */
async function fetchInstagramPermalink(
  mediaId: string,
  accessToken: string,
  username?: string,
): Promise<string> {
  try {
    const resp = await fetch(
      `${IG_GRAPH_BASE}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
    );
    if (resp.ok) {
      const data = (await resp.json()) as { permalink?: string };
      if (data.permalink) return data.permalink;
    }
  } catch {
    // network/parse error — fall through to the profile fallback
  }
  const clean = username ? username.replace(/^@/, '') : '';
  return clean ? `https://www.instagram.com/${clean}/` : 'https://www.instagram.com/';
}

/**
 * Normalize an Instagram feed image's aspect ratio into Meta's supported range
 * (0.8:1 / 4:5 → 1.91:1) by letterbox-padding it onto a larger canvas with
 * sharp, then re-uploading the padded bytes via the storage provider so Meta's
 * Graph API can fetch a public HTTPS URL of the corrected image.
 *
 * Returns the NEW public URL when the image was out of range + was padded.
 * Returns null ONLY when the original is already in range (no work needed —
 * the caller sends the original URL as-is, which is safe).
 *
 * THROWS PublishError('VALIDATION', ...) when the image is out of range AND
 * normalization cannot be completed — fetch failure, sharp decode failure,
 * missing width/height, sharp transform failure, or storage re-upload failure.
 * The caller (publish()) MUST propagate this throw so the publish fails with a
 * clear VALIDATION error instead of falling back to the original out-of-ratio
 * URL (which Meta would reject with code 36003 "The aspect ratio is not
 * supported"). Silently returning null on these errors was the root cause of
 * the 36003 rejections in the backend logs.
 *
 * Padding strategy (fit: 'contain' preserves the FULL image — no cropping):
 *   - too wide (ratio > 1.91): grow the canvas HEIGHT so width/height = 1.91
 *     (bars added top + bottom)
 *   - too tall (ratio < 0.8):  grow the canvas WIDTH  so width/height = 0.8
 *     (bars added left + right)
 * The bar color is a neutral dark (#18181b) matching the app background so the
 * padded image reads as a framed post rather than a JPEG artifact.
 */
async function normalizeInstagramImage(
  sourceUrl: string,
  storage: IStorageProvider,
): Promise<string | null> {
  const IG_MIN_RATIO = 0.8; // 4:5
  const IG_MAX_RATIO = 1.91; // 1.91:1

  // 1. Fetch the source image bytes (it's already a public HTTPS URL — Meta
  //    can fetch it, so the backend can too). A fetch failure here means Meta
  //    would hit the SAME failure when downloading image_url — surface it as a
  //    VALIDATION error instead of sending the bad URL and getting a 36003.
  let buf: Buffer;
  try {
    const resp = await fetch(sourceUrl, { redirect: 'follow' });
    if (!resp.ok) {
      throw new PublishError(
        'VALIDATION',
        `Failed to normalize image for Instagram: source image URL returned ` +
          `HTTP ${resp.status} ${resp.statusText} (${sourceUrl}). Meta's servers ` +
          `would hit the same error fetching image_url — fix the URL before publishing.`,
      );
    }
    buf = Buffer.from(await resp.arrayBuffer());
  } catch (err) {
    if (err instanceof PublishError) throw err;
    throw new PublishError(
      'VALIDATION',
      `Failed to normalize image for Instagram: could not fetch source image from ` +
        `${sourceUrl} — ${(err as Error).message}. Meta's servers would hit the ` +
        `same error — fix the URL before publishing.`,
    );
  }

  // 2. Read pixel dimensions. If sharp can't decode the image, Meta likely
  //    can't either — surface as VALIDATION rather than sending a bad URL.
  let width = 0;
  let height = 0;
  try {
    const meta = await sharp(buf).metadata();
    width = meta.width || 0;
    height = meta.height || 0;
  } catch (err) {
    throw new PublishError(
      'VALIDATION',
      `Failed to normalize image for Instagram: sharp could not decode the image ` +
        `from ${sourceUrl} — ${(err as Error).message}. Ensure the file is a valid ` +
        `JPEG, PNG, WebP, or GIF image.`,
    );
  }
  if (!width || !height) {
    throw new PublishError(
      'VALIDATION',
      `Failed to normalize image for Instagram: sharp decoded the image from ` +
        `${sourceUrl} but returned no width/height. The file may be corrupt or an ` +
        `unsupported format.`,
    );
  }

  const ratio = width / height;
  if (ratio >= IG_MIN_RATIO && ratio <= IG_MAX_RATIO) {
    return null; // already valid — no padding needed, send the original as-is
  }

  // 3. Compute the padded target canvas (preserve the full image via contain).
  let targetW: number;
  let targetH: number;
  if (ratio > IG_MAX_RATIO) {
    // too wide → grow height to bring ratio down to 1.91
    targetW = width;
    targetH = Math.round(width / IG_MAX_RATIO);
  } else {
    // too tall → grow width to bring ratio up to 0.8
    targetW = Math.round(height * IG_MIN_RATIO);
    targetH = height;
  }

  // 4. Letterbox-pad onto the target canvas (sharp 'contain' fits the original
  //    inside the box preserving its aspect ratio + fills the rest with the
  //    background color). Output JPEG (IG's preferred format). A failure here
  //    means the padded image can't be produced — surface as VALIDATION so the
  //    publish fails cleanly instead of sending the out-of-ratio original.
  let padded: Buffer;
  try {
    padded = await sharp(buf)
      .resize({
        width: targetW,
        height: targetH,
        fit: 'contain',
        background: { r: 24, g: 24, b: 27, alpha: 1 },
      })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
  } catch (err) {
    throw new PublishError(
      'VALIDATION',
      `Failed to normalize image for Instagram: sharp could not pad the image ` +
        `(${width}x${height}, ratio ${ratio.toFixed(3)}:1) onto a ${targetW}x${targetH} ` +
        `canvas — ${(err as Error).message}.`,
    );
  }

  // 5. Re-upload the padded bytes. S3/Supabase → public HTTPS URL Meta can
  //    fetch; local → /uploads/<file> resolved to PUBLIC_APP_URL below. A
  //    failure here means Meta would have no URL to fetch — surface as
  //    VALIDATION rather than sending the out-of-ratio original.
  let storedUrl: string;
  try {
    const stored = await storage.uploadBuffer(padded, 'image/jpeg', '.jpg');
    storedUrl = stored.url;
  } catch (err) {
    throw new PublishError(
      'VALIDATION',
      `Failed to normalize image for Instagram: the padded image was produced ` +
        `but could not be re-uploaded to storage — ${(err as Error).message}. ` +
        `Check STORAGE_PROVIDER config + bucket credentials.`,
    );
  }
  // ensurePublicMediaUrl returns absolute HTTPS URLs as-is + resolves relative
  // /uploads/ paths against PUBLIC_APP_URL (throws if unreachable — the caller
  // surfaces that as a VALIDATION error rather than sending a bad URL to Meta).
  return ensurePublicMediaUrl(storedUrl);
}

/**
 * Read a video's pixel dimensions (width + height) for IG REELS validation.
 *
 * Meta's reel spec (IG User Media reference, media_type=REELS): aspect ratio
 * 0.01:1 → 10:1 (9:16 recommended), max 1920 horizontal pixels, 3s–15min,
 * ≤300MB, H.264/HEVC MP4/MOV. Out-of-spec videos are rejected by Meta — we
 * surface that BEFORE sending to avoid a wasted /media create + 60s transcode
 * poll that ends in ERROR (container slots are capped at 400 per rolling 24h).
 *
 * Strategy (cheap → expensive):
 *   1. Fetch the bytes + try sharp(buf).metadata() — sharp reads width/height
 *      for some container/codec combos (it shells out to ffprobe internally
 *      when built with ffmpeg support). Fast path when it works.
 *   2. Fall back to the `ffprobe` CLI (available on the backend host) reading
 *      the local file path (for /uploads/ URLs) or the public URL directly.
 *   3. Return null if both fail — the caller logs a warning and sends the
 *      video as-is (do not block a publish we cannot validate; postiz +
 *      postflare send unvalidated and let Meta judge).
 *
 * We deliberately do NOT re-encode the video — that is too heavy for the
 * publish path. The caller rejects out-of-spec videos with a clear message
 * so the user re-encodes locally.
 */
async function readVideoDimensions(
  sourceUrl: string,
  logger: Logger,
): Promise<{ width: number; height: number } | null> {
  // 1. Try sharp on the fetched bytes (works for some formats; most videos
  //    fall through to ffprobe).
  try {
    const resp = await fetch(sourceUrl, { redirect: 'follow' });
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      const meta = await sharp(buf).metadata();
      if (meta.width && meta.height) {
        return { width: meta.width, height: meta.height };
      }
    }
  } catch (err) {
    // sharp couldn't read the video metadata (common for .mp4/.mov) — fall
    // through to ffprobe. debug-level because this is the expected path for
    // most videos, not a real error.
    logger.debug(
      `sharp could not read IG video metadata for ${sourceUrl}: ${(err as Error).message} — falling back to ffprobe.`,
    );
  }

  // 2. Fall back to ffprobe. Resolve /uploads/ URLs (relative OR absolute
  //    PUBLIC_APP_URL) to a local disk path so ffprobe reads from disk (faster
  //    + avoids Meta's tunnel roundtrip). For other HTTPS URLs (S3/B2/R2),
  //    ffprobe fetches them directly.
  const localPath = resolveLocalUploadPath(sourceUrl);
  const probeTarget = localPath ?? sourceUrl;
  try {
    // Inline require (matching uploads-dir.ts style) — lazy-load child_process
    // only when sharp fails, so the common image-heavy path never touches it.
    const { execFile } = require('child_process') as typeof import('child_process');
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=width,height',
          '-of',
          'csv=p=0',
          probeTarget,
        ],
        { timeout: 15000 },
        (error, out) => {
          if (error) reject(error);
          else resolve(out.trim());
        },
      );
    });
    // Output: "WIDTH,HEIGHT" (single video stream selected).
    const parts = stdout.split(',').map((p) => parseInt(p.trim(), 10));
    if (
      parts.length >= 2 &&
      parts[0] &&
      parts[1] &&
      !Number.isNaN(parts[0]) &&
      !Number.isNaN(parts[1])
    ) {
      return { width: parts[0], height: parts[1] };
    }
  } catch (err) {
    logger.warn(
      `Could not read IG REELS video dimensions via ffprobe for ${sourceUrl}: ${(err as Error).message}. ` +
        `Sending the video as-is — Meta may reject it if it falls outside the ` +
        `reel spec (aspect ratio 0.01:1–10:1, max 1920px wide).`,
    );
  }

  return null;
}
