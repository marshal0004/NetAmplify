'use client';

// NetAmplify Web — Admin panel (M8), the users table.
//
// The table styling is Postiz's (ported from
// apps/frontend/src/components/billing/billing.history.component.tsx — the
// grid columns + bg-newTableHeader header row, border-newTableBorder rows,
// text-newTableText header, mobile 2-col collapse), and the status-chip
// language is the app's M4 PostDrawer StatusChip port.
//
// Data is REAL ONLY: api.admin.users(token) → GET /api/admin/users
// (backend AdminGuard — role !== 'ADMIN' answers 403). The sidebar TopMenu
// already hides the Admin item for non-admins (components/layout/
// top.menu.tsx role filter); if a non-admin opens /admin directly anyway,
// the 403 is caught here and rendered as the "Admin access required"
// panel — the API is the gate, not the client.

import { useMemo } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { api, ApiError, type AdminUser } from '@/lib/api';
import { getTokenCookie } from '@/lib/auth';

/** The billing-history grid columns (postiz) — email, name, role, created. */
const COLUMNS =
  'grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_110px_150px] gap-x-[16px] items-center px-[16px]';

function RoleChip({ role }: { role: string }) {
  const admin = role === 'ADMIN';
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-[8px] rounded-[6px] px-[8px] py-[3px] text-[11px] font-[600] uppercase tracking-[0.4px]',
        admin
          ? 'bg-btnPrimary/10 text-btnPrimary'
          : 'bg-newColColor text-newTableText',
      )}
    >
      <span className="h-[8px] w-[8px] rounded-full bg-current shrink-0" />
      {role}
    </span>
  );
}

export function AdminView() {
  const token = getTokenCookie();
  const { data, isLoading, error } = useSWR(
    token ? ['admin-users', token] : null,
    () => api.admin.users(token!),
    { revalidateOnFocus: false },
  );
  const users = useMemo(() => data ?? [], [data]);

  // the API gate: AdminGuard answers 403 for every non-admin
  if (error instanceof ApiError && error.status === 403) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Admin
          </h1>
          <div className="flex flex-col items-center justify-center gap-[8px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[64px] text-center">
            <p className="text-[15px] font-[600] text-newTextColor">
              Admin access required
            </p>
            <p className="max-w-[380px] text-[13px] text-textItemBlur">
              Your account doesn&apos;t have admin rights — the admin panel is
              restricted to ADMIN accounts.
            </p>
            <a
              href="/dashboard"
              className="mt-[8px] rounded-[8px] border border-newTableBorder px-[14px] py-[8px] text-[13px] font-[500] text-newTextColor transition hover:bg-boxHover"
            >
              Back to dashboard
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <div className="h-[24px] w-[140px] rounded-[6px] bg-newSettings animate-pulse" />
          <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[24px] mobile:p-[16px] flex flex-col gap-[12px]">
            {Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className="flex items-center gap-[16px] px-[16px] py-[12px]"
              >
                <div className="h-[14px] w-[180px] rounded-[4px] bg-newSettings animate-pulse" />
                <div className="h-[14px] w-[120px] rounded-[4px] bg-newSettings animate-pulse" />
                <div className="ml-auto h-[22px] w-[70px] rounded-[6px] bg-newSettings animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
        <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Admin
          </h1>
          <div
            role="alert"
            className="rounded-[8px] border border-red-400/40 bg-red-400/10 p-[14px] text-[13px] leading-[1.5] text-red-400"
          >
            Could not load users ({error.message}). Refresh the page to try
            again.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-newBgColor">
      <div className="w-full max-w-[1100px] mx-auto p-[20px] mobile:p-[12px] flex flex-col gap-[20px]">
        <div>
          <h1 className="text-[24px] mobile:text-[20px] font-[600] text-newTextColor">
            Admin
          </h1>
          <p className="mt-[4px] text-[13px] text-textItemBlur">
            All registered accounts — {users.length} user
            {users.length === 1 ? '' : 's'}.
          </p>
        </div>

        <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner shadow-previewShadow p-[24px] mobile:p-[16px] flex flex-col gap-[16px]">
          {/* the postiz table header (billing.history pattern) */}
          <div className="flex flex-col">
            <div
              className={clsx(
                COLUMNS,
                'h-[48px] rounded-[8px] border border-newTableBorder bg-newTableHeader text-[14px] text-newTableText mobile:hidden',
              )}
            >
              <div>Email</div>
              <div>Name</div>
              <div>Role</div>
              <div>Created</div>
            </div>

            {users.length === 0 ? (
              // honest empty state
              <div className="flex flex-col items-center justify-center gap-[12px] py-[40px] px-[16px] text-center">
                <div className="text-[15px] text-newTableText">
                  No users yet
                </div>
                <div className="max-w-[360px] text-[13px] text-textItemBlur">
                  Registered accounts will appear here.
                </div>
              </div>
            ) : (
              users.map((user: AdminUser) => (
                <div
                  key={user.id}
                  className={clsx(
                    COLUMNS,
                    'min-h-[64px] py-[12px] border-b border-newTableBorder last:border-b-0 text-[14px] mobile:grid-cols-[minmax(0,1fr)_auto] mobile:gap-y-[6px] mobile:py-[14px] mobile:px-0',
                  )}
                >
                  <div className="min-w-0 flex flex-col mobile:col-start-1 mobile:row-start-1">
                    <div className="truncate font-[500] text-newTextColor">
                      {user.email}
                    </div>
                    <div className="text-[13px] text-textItemBlur truncate mobile:hidden">
                      {user.name}
                    </div>
                  </div>
                  <div className="truncate text-newTextColor mobile:hidden">
                    {user.name}
                  </div>
                  <div className="mobile:col-start-1 mobile:row-start-2">
                    <RoleChip role={user.role} />
                  </div>
                  <div className="text-textItemBlur mobile:col-start-2 mobile:row-start-1 mobile:text-end">
                    {dayjs(user.createdAt).format('MMM D, YYYY')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
