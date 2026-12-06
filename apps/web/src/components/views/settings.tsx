'use client';

// Settings view — ported from apps/frontend/src/pages/Settings.tsx (the Vite
// app's Settings page; the M-port sidebar (top.menu.tsx) already linked to
// /settings but the page was never ported — this closes that gap).
//
// Adaptations from the Vite original:
//   - framer-motion + shadcn/ui Card/Input/Button → plain JSX with the app's
//     Postiz design tokens (bg-newBgColorInner, border-newTableBorder, ...).
//   - react-router's useNavigate → next/navigation useRouter.
//   - authApi.deleteAccount() → direct apiFetch('/api/account') with the JWT
//     cookie (DELETE /api/account cascades per docs/02-SRS.md FR-015).

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import timezones from 'timezones-list';
import { useAuth, getTokenCookie } from '@/lib/auth';
import { api, apiFetch, ApiError, type ApiKeyView } from '@/lib/api';
import {
  browserTimezone,
  isTimezone,
  setUserTimezone,
} from '@/lib/timezone';

const inputClass =
  'mt-[6px] w-full rounded-[10px] border border-nxBorder bg-nxSurface2 px-[12px] py-[8px] text-[14px] text-newTextColor placeholder:text-textItemBlur focus:border-btnPrimary focus:outline-none focus:shadow-[0_0_0_2px_var(--new-btn-primary)]';

// postiz metric.component.tsx: the list has names that aren't IANA timezones
// — filter with the same Intl probe the backend uses.
const timezoneOptions = timezones.filter((zone) => isTimezone(zone.tzCode));

export function SettingsView() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --- timezone picker state (postiz MetricComponent) ---
  const [timezone, setTimezone] = useState<string>(user?.timezoneName || '');
  const [tzSaving, setTzSaving] = useState(false);
  const [tzError, setTzError] = useState<string | null>(null);

  // --- email notification prefs (postiz updateEmailNotifications) ---
  const [sendSuccessEmails, setSendSuccessEmails] = useState(
    user?.sendSuccessEmails ?? false,
  );
  const [sendFailureEmails, setSendFailureEmails] = useState(
    user?.sendFailureEmails ?? true,
  );
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  // --- API keys (postflare settings.ts keys endpoints) ---
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [keysLoading, setKeysLoading] = useState(true);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);

  const changeTimezone = useCallback(
    async (value: string) => {
      setTimezone(value);
      setTzSaving(true);
      setTzError(null);
      try {
        const token = getTokenCookie();
        // empty selection = Automatic (browser timezone) — postiz sends null
        await api.user.updateTimezone(token!, value || null);
        setUserTimezone(value || null);
        // everything on screen was rendered in the previous timezone
        // (postiz: window.location.reload())
        window.location.reload();
      } catch (err) {
        setTimezone(user?.timezoneName || '');
        setTzError(
          err instanceof ApiError ? err.message : 'Could not save the timezone',
        );
      } finally {
        setTzSaving(false);
      }
    },
    [user],
  );

  const saveEmailPrefs = useCallback(
    async (prefs: { sendSuccessEmails?: boolean; sendFailureEmails?: boolean }) => {
      setPrefsSaving(true);
      setPrefsError(null);
      try {
        const token = getTokenCookie();
        await api.user.updateEmailNotifications(token!, prefs);
      } catch (err) {
        setPrefsError(
          err instanceof ApiError ? err.message : 'Could not save the email preferences',
        );
      } finally {
        setPrefsSaving(false);
      }
    },
    [],
  );

  const loadApiKeys = useCallback(async () => {
    setKeysLoading(true);
    setKeysError(null);
    try {
      const token = getTokenCookie();
      setApiKeys(await api.apiKeys.list(token!));
    } catch (err) {
      setKeysError(err instanceof ApiError ? err.message : 'Could not load API keys');
    } finally {
      setKeysLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApiKeys();
  }, [loadApiKeys]);

  const createApiKey = useCallback(async () => {
    const name = newKeyName.trim();
    if (!name) return;
    setKeyBusy(true);
    setKeysError(null);
    try {
      const token = getTokenCookie();
      const created = await api.apiKeys.create(token!, name);
      // The raw token is returned EXACTLY once — show it until dismissed.
      setCreatedToken(created.token);
      setNewKeyName('');
      await loadApiKeys();
    } catch (err) {
      setKeysError(err instanceof ApiError ? err.message : 'Could not create the API key');
    } finally {
      setKeyBusy(false);
    }
  }, [newKeyName, loadApiKeys]);

  const revokeApiKey = useCallback(
    async (id: string) => {
      setKeyBusy(true);
      setKeysError(null);
      try {
        const token = getTokenCookie();
        await api.apiKeys.remove(token!, id);
        await loadApiKeys();
      } catch (err) {
        setKeysError(err instanceof ApiError ? err.message : 'Could not revoke the API key');
      } finally {
        setKeyBusy(false);
      }
    },
    [loadApiKeys],
  );

  async function handleDeleteAccount() {
    setError(null);

    if (deleteConfirm !== 'DELETE') {
      setError('Type "DELETE" to confirm.');
      return;
    }

    setLoading(true);
    try {
      const token = getTokenCookie();
      await apiFetch<void>('/api/account', { method: 'DELETE' }, token);
      logout();
      router.push('/');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to delete account',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] overflow-y-auto bg-newBgColor w-full max-w-[1280px] mx-auto p-[24px] mobile:p-[16px]">
      {/* M12: header <Title/> is the H1 ("Settings"); no duplicate. */}

      {/* Profile */}
      <section className="flex flex-col gap-[12px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px]">
        <h2 className="text-[16px] font-[600] text-newTextColor">Profile</h2>
        <div>
          <label
            htmlFor="settings-name"
            className="text-[13px] font-[500] text-textItemBlur"
          >
            Name
          </label>
          <input
            id="settings-name"
            value={user?.name ?? ''}
            readOnly
            className={inputClass}
          />
        </div>
        <div>
          <label
            htmlFor="settings-email"
            className="text-[13px] font-[500] text-textItemBlur"
          >
            Email
          </label>
          <input
            id="settings-email"
            value={user?.email ?? ''}
            readOnly
            className={inputClass}
          />
        </div>
        <div>
          <label
            htmlFor="settings-role"
            className="text-[13px] font-[500] text-textItemBlur"
          >
            Role
          </label>
          <input
            id="settings-role"
            value={user?.role === 'ADMIN' ? 'ADMIN' : 'USER'}
            readOnly
            className={inputClass}
          />
        </div>
        <p className="text-[12px] text-textItemBlur">
          Profile editing is coming in a future update.
        </p>
      </section>

      {/* Timezone (postiz metric.component.tsx picker) */}
      <section className="flex flex-col gap-[12px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px]">
        <h2 className="text-[16px] font-[600] text-newTextColor">Timezone</h2>
        <p className="text-[12px] text-textItemBlur">
          Used to render every date (calendar, scheduling, analytics) in your
          local time. &quot;Automatic&quot; follows this browser&apos;s
          timezone ({browserTimezone()}).
        </p>
        <div className="max-w-[360px]">
          <label
            htmlFor="settings-timezone"
            className="text-[13px] font-[500] text-textItemBlur"
          >
            Timezone
          </label>
          <select
            id="settings-timezone"
            value={timezone}
            disabled={tzSaving}
            onChange={(e) => void changeTimezone(e.target.value)}
            className={`${inputClass} mt-0 cursor-pointer`}
          >
            <option value="">Automatic ({browserTimezone()})</option>
            {timezoneOptions.map((zone) => (
              <option key={zone.tzCode} value={zone.tzCode}>
                {zone.label}
              </option>
            ))}
          </select>
        </div>
        {tzError && (
          <p className="rounded-[8px] bg-red-500/10 px-[12px] py-[8px] text-[13px] text-red-400">
            {tzError}
          </p>
        )}
      </section>

      {/* Email notification prefs (postiz EmailNotificationsDto) */}
      <section className="flex flex-col gap-[12px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px]">
        <h2 className="text-[16px] font-[600] text-newTextColor">
          Email notifications
        </h2>
        <p className="text-[12px] text-textItemBlur">
          Which publish outcomes send you an email. Requires the backend to
          have an email provider configured (EMAIL_PROVIDER), otherwise
          emails are skipped.
        </p>
        <label className="flex items-center gap-[10px] text-[13px] text-newTextColor">
          <input
            type="checkbox"
            checked={sendSuccessEmails}
            disabled={prefsSaving}
            onChange={(e) => {
              setSendSuccessEmails(e.target.checked);
              void saveEmailPrefs({ sendSuccessEmails: e.target.checked });
            }}
            className="h-[16px] w-[16px] cursor-pointer accent-[#612BD3]"
          />
          Email me when a post is published
        </label>
        <label className="flex items-center gap-[10px] text-[13px] text-newTextColor">
          <input
            type="checkbox"
            checked={sendFailureEmails}
            disabled={prefsSaving}
            onChange={(e) => {
              setSendFailureEmails(e.target.checked);
              void saveEmailPrefs({ sendFailureEmails: e.target.checked });
            }}
            className="h-[16px] w-[16px] cursor-pointer accent-[#612BD3]"
          />
          Email me when a post fails (recommended)
        </label>
        {prefsError && (
          <p className="rounded-[8px] bg-red-500/10 px-[12px] py-[8px] text-[13px] text-red-400">
            {prefsError}
          </p>
        )}
      </section>

      {/* Developer API keys (postflare settings.ts keys panel) */}
      <section className="flex flex-col gap-[12px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px]">
        <h2 className="text-[16px] font-[600] text-newTextColor">
          Developer API keys
        </h2>
        <p className="text-[12px] text-textItemBlur">
          Automate NetAmplify from scripts and tools: send
          &quot;Authorization: Bearer &lt;key&gt;&quot; to
          <code className="mx-[4px] rounded-[4px] bg-newColColor px-[4px] py-[1px] text-[11px]">/api/public/v1/*</code>
          (list posts, get a post, publish a PostCard). Keys are stored
          hashed — the full token is shown once at creation.
        </p>
        <div className="flex flex-wrap items-end gap-[10px]">
          <div className="min-w-[220px] flex-1 max-w-[360px]">
            <label
              htmlFor="settings-key-name"
              className="text-[13px] font-[500] text-textItemBlur"
            >
              Key name
            </label>
            <input
              id="settings-key-name"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="e.g. CI pipeline"
              className={`${inputClass} mt-0`}
            />
          </div>
          <button
            type="button"
            onClick={() => void createApiKey()}
            disabled={keyBusy || !newKeyName.trim()}
            className="rounded-[8px] bg-[#612BD3] px-[16px] py-[8px] text-[13px] font-[600] text-white transition hover:bg-[#622FF6] disabled:opacity-50"
          >
            {keyBusy ? 'Working…' : 'Create key'}
          </button>
        </div>
        {createdToken && (
          <div className="rounded-[10px] border border-[#612BD3]/40 bg-[#612BD3]/5 p-[12px]">
            <p className="text-[12px] font-[600] text-newTextColor">
              Copy your key now — it will never be shown again:
            </p>
            <code className="mt-[6px] block break-all rounded-[6px] bg-nxSurface2 px-[10px] py-[8px] text-[12px] text-newTextColor">
              {createdToken}
            </code>
            <button
              type="button"
              onClick={() => setCreatedToken(null)}
              className="mt-[8px] text-[12px] font-[600] text-[#612BD3] hover:text-[#622FF6]"
            >
              I saved it — hide
            </button>
          </div>
        )}
        {keysError && (
          <p className="rounded-[8px] bg-red-500/10 px-[12px] py-[8px] text-[13px] text-red-400">
            {keysError}
          </p>
        )}
        {keysLoading ? (
          <p className="text-[13px] text-textItemBlur">Loading keys…</p>
        ) : apiKeys.length === 0 ? (
          <p className="text-[13px] text-textItemBlur">No API keys yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-[10px] border border-newTableBorder">
            <table className="w-full text-[12px] min-w-[420px]">
              <thead>
                <tr className="text-textItemBlur">
                  <th className="text-left font-[600] px-[12px] py-[6px]">Name</th>
                  <th className="text-left font-[600] px-[12px] py-[6px]">Key</th>
                  <th className="text-left font-[600] px-[12px] py-[6px]">Last used</th>
                  <th className="text-left font-[600] px-[12px] py-[6px]">Created</th>
                  <th className="px-[12px] py-[6px]" />
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((key) => (
                  <tr key={key.id} className="border-t border-newTableBorder">
                    <td className="px-[12px] py-[7px] font-[600] text-newTextColor">{key.name}</td>
                    <td className="px-[12px] py-[7px] text-textItemBlur font-mono">{key.prefix}…</td>
                    <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                      {key.lastUsedAt
                        ? new Date(key.lastUsedAt).toLocaleString()
                        : 'never'}
                    </td>
                    <td className="px-[12px] py-[7px] text-textItemBlur whitespace-nowrap">
                      {new Date(key.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-[12px] py-[7px] text-right">
                      <button
                        type="button"
                        onClick={() => void revokeApiKey(key.id)}
                        disabled={keyBusy}
                        className="rounded-[6px] border border-red-500/40 px-[10px] py-[4px] text-[12px] font-[600] text-red-400 transition hover:bg-red-500/10 disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Trust & Security */}
      <section className="flex flex-col gap-[12px] rounded-[14px] border border-newTableBorder bg-newBgColorInner p-[20px]">
        <h2 className="text-[16px] font-[600] text-newTextColor">
          Trust &amp; Security
        </h2>
        <div className="rounded-[10px] border border-newTableBorder p-[16px]">
          <h3 className="mb-[10px] text-[14px] font-[600] text-newTextColor">
            How we protect you
          </h3>
          <ul className="flex list-disc flex-col gap-[8px] ps-[20px] text-[13px] text-newTextColor">
            <li>
              We never see or store your platform passwords — OAuth or keys you
              control, only.
            </li>
            <li>
              Credentials are encrypted at rest (AES-256-GCM) — a database
              breach alone cannot expose usable credentials.
            </li>
            <li>
              We request the minimum permissions possible: posting only. No
              DMs, no password changes, no account access.
            </li>
            <li>
              Everything is revocable instantly — disconnect here, or revoke on
              the platform; we detect it and stop immediately.
            </li>
            <li>
              Every connection and publish is audit-logged; you can export or
              delete all your data anytime.
            </li>
          </ul>
        </div>
      </section>

      {/* Danger Zone */}
      <section className="flex flex-col gap-[12px] rounded-[12px] border border-red-500/20 bg-red-500/5 p-[20px]">
        <h2 className="text-[16px] font-[600] text-red-400">Danger Zone</h2>
        <p className="text-[13px] text-textItemBlur">
          Permanently delete your account and all associated data (Post Cards,
          connections, publish history). This action cannot be undone.
        </p>
        {error && (
          <p className="rounded-[8px] bg-red-500/10 px-[12px] py-[8px] text-[13px] text-red-400">
            {error}
          </p>
        )}
        <div>
          <label
            htmlFor="settings-delete-confirm"
            className="text-[13px] font-[500] text-textItemBlur"
          >
            Type &quot;DELETE&quot; to confirm
          </label>
          <input
            id="settings-delete-confirm"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder="DELETE"
            className={`${inputClass} max-w-[280px]`}
          />
        </div>
        <button
          type="button"
          onClick={handleDeleteAccount}
          disabled={loading || deleteConfirm !== 'DELETE'}
          className="w-fit rounded-[8px] bg-red-600 px-[16px] py-[8px] text-[13px] font-[600] text-white transition hover:bg-red-700 disabled:opacity-50"
        >
          {loading ? 'Deleting…' : 'Permanently delete account'}
        </button>
      </section>
    </div>
  );
}
