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

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, getTokenCookie } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';

const inputClass =
  'mt-[6px] w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor placeholder:text-textItemBlur focus:border-btnPrimary focus:outline-none';

export function SettingsView() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="flex flex-1 flex-col gap-[16px] overflow-y-auto bg-newBgColor p-[20px] mobile:p-[12px]">
      <h1 className="text-[24px] font-[600] text-newTextColor">Settings</h1>

      {/* Profile */}
      <section className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[20px]">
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

      {/* Trust & Security */}
      <section className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[20px]">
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
