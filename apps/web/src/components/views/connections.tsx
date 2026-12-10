'use client';

// NetAmplify Web — Connections page (the Connect Checklist).
//
// Behavior ported from apps/frontend/src/pages/ConnectChecklist.tsx (the
// Vite app): per-platform cards with connect forms + step-by-step guides,
// OAuth start redirect, X one-click browser capture, X test publish,
// "Why is this safe?" trust copy, disconnect with confirm.
// Visual language ported from Postiz (cards: bg-newBgColorInner
// rounded-[12px] border-newTableBorder; buttons like automation select).
// Data layer adapted: react-query → SWR (apps/web's server-state lib).
// ONLY the 10 NetAmplify platforms render — the list comes from
// @/lib/platforms (user-fixed list).

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { api, ApiError, type Connection } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';
import {
  PLATFORM_ROWS,
  platformName,
  platformIcon,
} from '@/lib/platforms';
import { PlatformIcon } from '@/components/PlatformIcon';
import { Input } from '@/components/ui/input';
import { CheckIcon } from '@/components/ui/icons';

// ---------------------------------------------------------------------------
// Trust copy — ported verbatim from the Vite ConnectChecklist.tsx
// ---------------------------------------------------------------------------
const trustCopy: Record<string, string> = {
  LINKEDIN:
    "You'll log in on LinkedIn's official page — NetAmplify never sees your password. We receive only a limited permission to post on your behalf, and you can revoke it anytime in your LinkedIn settings.",
  DISCORD:
    "A webhook can only post to ONE channel in your server. Even in a worst case, it can't read messages, DMs, or touch your account. Delete the webhook in your server settings anytime and it's dead instantly.",
  DEVTO:
    "You generate this key yourself in your account's settings. It can only manage content — and you can regenerate or delete it whenever you want.",
  TELEGRAM:
    'The bot is YOURS — you create it with @BotFather and control it. We only get the ability to send messages to the one channel where you made it an admin. Remove the bot anytime.',
  BLUESKY:
    'Bluesky built App Passwords exactly for this: separate from your real password, limited to posting, revocable in one click.',
  TWITTER_COOKIE:
    'Your X session is stored encrypted (AES-256-GCM) — we never see your X password. The session only allows posting tweets; we can\'t read your DMs, change your password, or take over your account. Log out of x.com on any device to instantly invalidate it.',
  FACEBOOK:
    "You'll log in on Facebook's official page — NetAmplify never sees your password. We receive only a limited permission to post to your Facebook Page, and you can revoke it anytime in your Facebook settings.",
  INSTAGRAM:
    "You'll log in on Meta's official page — NetAmplify never sees your password. We receive only a limited permission to post to your Instagram Business account, and you can revoke it anytime in your Meta settings.",
  YOUTUBE:
    "You'll log in on Google's official page — NetAmplify never sees your password. We receive only a limited permission to upload on your behalf, and you can revoke it anytime in your Google security settings.",
  THREADS:
    "You'll log in on Threads' official page (via Meta) — NetAmplify never sees your password. We receive only a limited permission to post on your behalf, and you can revoke it anytime in your Threads settings.",
};

interface FieldConfig {
  key: string;
  label: string;
  placeholder: string;
  type?: string;
}

interface PlatformConnectConfig {
  fields?: FieldConfig[];
  steps: { text: string; link?: string; linkText?: string }[];
  docsLink?: string;
}

// ---------------------------------------------------------------------------
// Connect forms + step-by-step guides — ported verbatim from the Vite app
// ---------------------------------------------------------------------------
const platformConfig: Record<string, PlatformConnectConfig> = {
  DISCORD: {
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook URL',
        placeholder: 'https://discord.com/api/webhooks/...',
      },
    ],
    steps: [
      { text: 'Open your Discord server' },
      {
        text: 'Click the ⚙️ gear icon next to any channel (e.g., #general)',
      },
      { text: 'Click "Integrations" → "Webhooks"' },
      { text: 'Click "New Webhook" → "Copy Webhook URL"' },
      { text: 'Paste the URL above and click Connect' },
    ],
    docsLink:
      'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks',
  },
  DEVTO: {
    fields: [
      { key: 'apiKey', label: 'API Key', placeholder: 'Your Dev.to API key' },
    ],
    steps: [
      {
        text: 'Open Dev.to settings (opens in new tab)',
        link: 'https://dev.to/settings/extensions',
        linkText: 'Open Dev.to Settings',
      },
      { text: 'Scroll down to "DEV Community API Keys"' },
      { text: 'Click "Generate API Key"' },
      { text: 'Copy the key and paste it above' },
    ],
    docsLink:
      'https://developers.forem.com/api/v1#section/Authentication',
  },
  TELEGRAM: {
    fields: [
      {
        key: 'botToken',
        label: 'Bot Token',
        placeholder: '1234567890:AAH...',
      },
      {
        key: 'channel',
        label: 'Channel @username',
        placeholder: '@mychannel',
      },
    ],
    steps: [
      {
        text: 'Open Telegram and search for @BotFather (opens in new tab)',
        link: 'https://t.me/BotFather',
        linkText: 'Open @BotFather',
      },
      { text: 'Send /newbot and follow the prompts to name it' },
      { text: 'Copy the Bot Token provided and paste it above' },
      { text: 'Create a Telegram channel (or use existing)' },
      {
        text: 'Go to channel settings → Administrators → Add your bot as admin',
      },
      { text: 'Enter your channel @username above (e.g., @mychannel)' },
    ],
    docsLink: 'https://core.telegram.org/bots/api',
  },
  BLUESKY: {
    fields: [
      { key: 'handle', label: 'Handle', placeholder: 'jane.bsky.social' },
      {
        key: 'appPassword',
        label: 'App Password',
        placeholder: 'abcd-efgh-ijkl-mnop',
      },
    ],
    steps: [
      {
        text: 'Open Bluesky settings (opens in new tab)',
        link: 'https://bsky.app/settings/app-passwords',
        linkText: 'Open Bluesky Settings',
      },
      { text: 'Click "Add App Password"' },
      { text: 'Name it "NetAmplify" and click "Create"' },
      {
        text: 'Copy the app password (format: xxxx-xxxx-xxxx-xxxx)',
      },
      { text: 'Enter your Bluesky handle (e.g., jane.bsky.social) above' },
      { text: 'Paste the app password above' },
    ],
    docsLink: 'https://atproto.com/specs/xrpc#app-password',
  },
  LINKEDIN: {
    steps: [
      {
        text: "Click \"Connect via OAuth\" to log in on LinkedIn's official page.",
      },
    ],
  },
  FACEBOOK: {
    steps: [
      {
        text: "Click \"Connect via OAuth\" to log in on Facebook's official page.",
      },
    ],
  },
  INSTAGRAM: {
    steps: [
      {
        text: "Click \"Connect via OAuth\" to log in on Meta's official page.",
      },
    ],
  },
  YOUTUBE: {
    steps: [
      {
        text: "Click \"Connect via OAuth\" to log in on Google's official page.",
      },
    ],
  },
  THREADS: {
    steps: [
      {
        text: "Click \"Connect via OAuth\" to log in on Threads' official page.",
      },
    ],
  },
  TWITTER_COOKIE: {
    steps: [
      {
        text: 'Click "Connect via Browser Login" — a browser window opens',
      },
      {
        text: 'Log in to X (Twitter) normally (username, password, 2FA if needed)',
      },
      { text: 'The browser auto-closes when login completes' },
      { text: 'Your connection is saved — no copy-paste required!' },
    ],
    docsLink: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies',
  },
};

export function ConnectionsView() {
  const token = getTokenCookie();
  const { data: connections, isLoading, mutate } = useSWR(
    token ? ['connections', token] : null,
    () => api.connections.list(token!),
    { revalidateOnFocus: false },
  );

  const [expandedPlatform, setExpandedPlatform] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<
    Record<string, Record<string, string>>
  >({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [capturingPlatform, setCapturingPlatform] = useState<string | null>(
    null,
  );
  const [publishingPlatform, setPublishingPlatform] = useState<string | null>(
    null,
  );
  const [publishResult, setPublishResult] = useState<
    Record<string, string>
  >({});
  const [busyPlatform, setBusyPlatform] = useState<string | null>(null);

  // The 10 display rows, ordered by the user's fixed list; a row is
  // connected when the backend reports a connection for either of the
  // X variants (TWITTER OAuth / TWITTER_COOKIE).
  const rows = useMemo(() => {
    const byPlatform = new Map<string, Connection>();
    for (const c of connections || []) {
      const prev = byPlatform.get(c.platform);
      // keep the connected variant when both exist
      if (!prev || prev.platformUsername === null) {
        byPlatform.set(c.platform, c);
      }
    }
    return PLATFORM_ROWS.map((p) => {
      const conn =
        p.id === 'TWITTER'
          ? byPlatform.get('TWITTER_COOKIE') ?? byPlatform.get('TWITTER')
          : byPlatform.get(p.id);
      return { platform: p, conn };
    });
  }, [connections]);

  const connectedCount = rows.filter(
    (r) => r.conn && r.conn.platformUsername !== null,
  ).length;

  function handleConnect(platformId: string) {
    const config = platformConfig[platformId];
    if (!config?.fields) {
      // OAuth platform → full-page redirect with the JWT in the query
      const t = getTokenCookie();
      if (!t) {
        setErrors({ global: 'You must be logged in to connect platforms.' });
        return;
      }
      window.location.href = `${api.connections.oauthStart(
        platformId === 'TWITTER' ? 'twitter' : platformId,
      )}?token=${t}`;
      return;
    }
    const values = formValues[platformId] ?? {};
    setBusyPlatform(platformId);
    setErrors({});
    api
      .connections
      .connect(getTokenCookie()!, platformId, values)
      .then(() => mutate())
      .catch((err) => {
        if (err instanceof ApiError) setErrors({ global: err.message });
      })
      .finally(() => setBusyPlatform(null));
  }

  function handleDisconnect(platformId: string) {
    if (
      !confirm(
        `Disconnect ${platformName(platformId)}? You'll need to reconnect to publish again.`,
      )
    ) {
      return;
    }
    setBusyPlatform(platformId);
    api
      .connections
      .disconnect(getTokenCookie()!, platformId)
      .then(() => mutate())
      .catch((err) => {
        if (err instanceof ApiError) setErrors({ global: err.message });
      })
      .finally(() => setBusyPlatform(null));
  }

  /** X one-click browser login (blocks up to 5 minutes). */
  async function handleBrowserCapture() {
    setCapturingPlatform('TWITTER_COOKIE');
    setErrors({});
    try {
      const t = getTokenCookie();
      if (!t) {
        setErrors({
          global: 'You must be logged in to NetAmplify to connect platforms.',
        });
        return;
      }
      const result = await api.connections.captureTwitter(t);
      setPublishResult((prev) => ({
        ...prev,
        TWITTER_COOKIE: `✓ Connected as ${result.username}`,
      }));
      await mutate();
    } catch (err) {
      // The capture endpoint blocks up to 5 minutes while the user logs in
      // in the Chromium window. A network-level failure here is almost
      // always the dev proxy / connection dropping, NOT the capture itself
      // (the backend capture keeps running) — say so, and tell the user to
      // watch the backend log / retry, instead of a raw socket error.
      const raw = err instanceof Error ? err.message : String(err);
      const networkish =
        /socket hang up|ECONNRESET|fetch failed|Failed to fetch|network/i.test(raw);
      const message = networkish
        ? 'The connection to the backend dropped while waiting for the X login to complete. ' +
          'The capture may still have finished on the backend — check the Connections list ' +
          '(refresh) or the backend log; if X is not Connected, click Log in with X again.'
        : raw || 'Browser capture failed. Please try again.';
      setErrors({ global: message });
    } finally {
      setCapturingPlatform(null);
    }
  }

  async function handleTestPublish() {
    setPublishingPlatform('TWITTER_COOKIE');
    setErrors({});
    setPublishResult({});
    try {
      const t = getTokenCookie();
      if (!t) {
        setErrors({ global: 'You must be logged in to NetAmplify.' });
        return;
      }
      const result = await api.publish.testPublishTwitter(t);
      if (result.success) {
        setPublishResult({ TWITTER_COOKIE: `✅ Posted! ${result.url}` });
      } else {
        setPublishResult({
          TWITTER_COOKIE: `❌ Failed: ${result.error || 'Unknown error'}`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPublishResult({ TWITTER_COOKIE: `❌ Error: ${message}` });
    } finally {
      setPublishingPlatform(null);
    }
  }

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-textItemBlur text-[14px]">
        Loading connections…
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 bg-newBgColor overflow-y-auto">
      <div className="w-full max-w-[1280px] mx-auto p-[24px] mobile:p-[16px] flex flex-col gap-[20px]">
        {/* Header */}
        <div>
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Connect your platforms
          </h1>
          <p className="mt-[4px] text-[13px] text-textItemBlur">
            Connect each platform once. After that, you can publish to all of
            them with one click.
          </p>
          {/* Progress bar */}
          <div className="mt-[12px] flex items-center gap-[12px]">
            <div className="h-[8px] flex-1 overflow-hidden rounded-full bg-newColColor">
              <div
                className="h-full rounded-full bg-btnPrimary transition-all"
                style={{
                  width: `${(connectedCount / PLATFORM_ROWS.length) * 100}%`,
                }}
              />
            </div>
            <span className="text-[13px] font-[500] text-textItemBlur">
              {connectedCount}/{PLATFORM_ROWS.length} connected
            </span>
          </div>
        </div>

        {/* Error banner */}
        {errors.global && (
          <div className="rounded-[8px] border border-red-500/30 bg-red-500/10 p-[12px] text-[13px] text-red-400">
            {errors.global}
          </div>
        )}

        {/* Browser capture in-progress banner */}
        {capturingPlatform === 'TWITTER_COOKIE' && (
          <div className="rounded-[8px] border border-emerald-500/30 bg-emerald-500/10 p-[16px]">
            <div className="flex items-start gap-[12px]">
              <div className="w-[28px] h-[28px] shrink-0 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-400" />
              <div className="flex-1">
                <h3 className="text-[14px] font-[600] text-emerald-300">
                  A browser window is opening…
                </h3>
                <p className="mt-[4px] text-[13px] text-emerald-400/80">
                  Please complete the login in the browser window that just
                  opened. Once you&apos;re logged in to X (Twitter), the window
                  will auto-close and your connection will be saved.
                </p>
                <p className="mt-[8px] text-[12px] text-emerald-400/60">
                  ⏱️ Timeout: 5 minutes. 🔒 We never see your password — only
                  your session is captured (encrypted AES-256-GCM).
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Success banner for browser capture */}
        {publishResult['TWITTER_COOKIE']?.startsWith('✓') &&
          !capturingPlatform && (
            <div className="rounded-[8px] border border-green-500/30 bg-green-500/10 p-[12px] text-[13px] text-green-400">
              {publishResult['TWITTER_COOKIE']}
            </div>
          )}

        {/* Platform cards grid */}
        <div className="grid gap-[16px] md:grid-cols-2">
          {rows.map(({ platform, conn }) => {
            const isConnected =
              !!conn && conn.platformUsername !== null;
            const config = platformConfig[platform.id];
            const fields = config?.fields;
            const isExpanded = expandedPlatform === platform.id;
            const formValuesForPlatform = formValues[platform.id] ?? {};
            const isX = platform.id === 'TWITTER';

            return (
              <div
                key={platform.id}
                className={clsx(
                  'relative overflow-hidden rounded-[14px] border bg-newBgColorInner p-[16px]',
                  isConnected
                    ? 'border-green-500/20'
                    : 'border-newTableBorder',
                )}
              >
                <div className="flex items-start justify-between gap-[8px]">
                  <div className="flex items-center gap-[10px]">
                    <PlatformIcon
                      identifier={platformIcon(platform.id)}
                      size={28}
                      className="w-[28px] h-[28px] rounded-[6px]"
                    />
                    <div>
                      <h3 className="text-[15px] font-[600] text-newTextColor">
                        {platformName(platform.id)}
                      </h3>
                      {isConnected ? (
                        <div className="mt-[2px] flex items-center gap-[6px]">
                          <span className="flex w-[16px] h-[16px] items-center justify-center rounded-full bg-green-500 text-white">
                            <CheckIcon size={10} />
                          </span>
                          <span className="text-[13px] text-green-400">
                            Connected as {conn!.platformUsername}
                          </span>
                        </div>
                      ) : (
                        <span className="mt-[2px] block text-[13px] text-textItemBlur">
                          Not connected
                        </span>
                      )}
                    </div>
                  </div>
                  {isConnected ? (
                    <div className="flex gap-[8px]">
                      {isX && (
                        <button
                          type="button"
                          onClick={handleTestPublish}
                          disabled={publishingPlatform !== null}
                          className="px-[10px] py-[6px] rounded-[8px] text-[13px] font-[600] bg-btnPrimary text-btnText hover:opacity-90 disabled:opacity-50"
                        >
                          {publishingPlatform
                            ? 'Publishing…'
                            : 'Test Publish'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleDisconnect(
                            platform.id === 'TWITTER' && conn!.platform === 'TWITTER_COOKIE'
                              ? 'TWITTER_COOKIE'
                              : platform.id,
                          )
                        }
                        disabled={busyPlatform === platform.id}
                        className="px-[10px] py-[6px] rounded-[8px] text-[13px] font-[500] border border-newTableBorder text-textItemBlur hover:text-red-400 hover:border-red-500/30 disabled:opacity-50"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : isX ? (
                    <button
                      type="button"
                      onClick={handleBrowserCapture}
                      disabled={capturingPlatform !== null}
                      className="px-[10px] py-[6px] rounded-[8px] text-[13px] font-[600] bg-btnPrimary text-btnText hover:opacity-90 disabled:opacity-50"
                    >
                      {capturingPlatform
                        ? 'Waiting for login…'
                        : 'Connect via Browser Login'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleConnect(platform.id)}
                      disabled={busyPlatform === platform.id}
                      className="px-[10px] py-[6px] rounded-[8px] text-[13px] font-[600] bg-btnPrimary text-btnText hover:opacity-90 disabled:opacity-50"
                    >
                      {fields ? 'Connect' : 'Connect via OAuth'}
                    </button>
                  )}
                </div>

                {/* Connect form (simple platforms only — not X browser login) */}
                {!isConnected &&
                  fields &&
                  platform.id !== 'TWITTER' && (
                    <div className="mt-[12px] flex flex-col gap-[8px]">
                      {fields.map((f) => (
                        <Input
                          key={f.key}
                          id={`${platform.id}-${f.key}`}
                          label={f.label}
                          type={f.type ?? 'text'}
                          placeholder={f.placeholder}
                          value={formValuesForPlatform[f.key] ?? ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({
                              ...prev,
                              [platform.id]: {
                                ...prev[platform.id],
                                [f.key]: e.target.value,
                              },
                            }))
                          }
                        />
                      ))}

                      {/* Step-by-step instructions */}
                      <div className="rounded-[8px] border border-newTableBorder bg-newColColor p-[12px]">
                        <p className="mb-[8px] text-[12px] font-[600] text-newTableTextFocused">
                          📋 How to connect:
                        </p>
                        <ol className="flex flex-col gap-[6px]">
                          {config!.steps.map((step, idx) => (
                            <li
                              key={idx}
                              className="flex gap-[8px] text-[12px] text-textItemBlur"
                            >
                              <span className="flex w-[16px] h-[16px] shrink-0 items-center justify-center rounded-full bg-btnPrimary text-btnText text-[10px]">
                                {idx + 1}
                              </span>
                              <span>
                                {step.text}
                                {step.link && (
                                  <a
                                    href={step.link}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="ml-[4px] text-btnPrimary hover:underline"
                                  >
                                    {step.linkText ?? 'Open →'}
                                  </a>
                                )}
                              </span>
                            </li>
                          ))}
                        </ol>
                        {config!.docsLink && (
                          <a
                            href={config!.docsLink}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-[8px] block text-[12px] text-textItemBlur hover:text-newTextColor"
                          >
                            📖 Read official docs
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                {/* OAuth instructions */}
                {!isConnected && !fields && config?.steps && (
                  <div className="mt-[12px] rounded-[8px] border border-newTableBorder bg-newColColor p-[12px]">
                    <p className="text-[12px] text-textItemBlur">
                      {config.steps[0].text}
                    </p>
                  </div>
                )}

                {/* Publish result (Test Publish on cookie platforms) */}
                {publishResult[platform.id] && (
                  <div className="mt-[12px] rounded-[8px] border border-newTableBorder bg-newColColor p-[12px] text-[13px] text-newTextColor">
                    {publishResult[platform.id]}
                  </div>
                )}

                {/* "Why is this safe?" expander */}
                <button
                  type="button"
                  onClick={() =>
                    setExpandedPlatform(isExpanded ? null : platform.id)
                  }
                  className="mt-[12px] flex items-center gap-[4px] text-[12px] font-[600] text-btnPrimary hover:text-newTableTextFocused"
                >
                  {isExpanded ? '− Hide' : '+ Why is this safe?'}
                </button>
                {isExpanded && (
                  <p className="mt-[8px] text-[13px] leading-relaxed text-textItemBlur">
                    {trustCopy[platform.id]}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
