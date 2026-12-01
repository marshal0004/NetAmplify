'use client';

// NetAmplify Web — sidebar menu.
//
// Ported from postiz apps/frontend/src/components/layout/top.menu.tsx
// (firstMenu/secondMenu + role filtering). Adaptation: the items are
// NetAmplify's routes — Dashboard, Calendar, History, Composer, Tags,
// Analytics (top group) and Connections, Settings, Admin (bottom group).
// Icons: Calendar/Analytics/Settings SVGs are copied verbatim from postiz;
// the rest are matching minimal 1.5-stroke SVGs in the same style.
// Postiz-only items (Agent, Automations, Media, Affiliate, Billing,
// organization/streak/notification widgets) are NOT ported — NetAmplify
// does not have those features.

import { FC, ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { MenuItem } from './menu-item';

interface MenuItemInterface {
  name: string;
  icon: ReactNode;
  path: string;
  role?: string[];
  hide?: boolean;
}

export const useMenuItem = () => {
  const { user } = useAuth();

  const firstMenu = [
    {
      name: 'Dashboard',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="21"
          viewBox="0 0 21 21"
          fill="none"
        >
          <path
            d="M1.5 9V4C1.5 3.44772 1.94772 3 2.5 3H7.5V9M7.5 9V3H13.5V9M7.5 9H19.5V17C19.5 17.5523 19.0523 18 18.5 18H2.5C1.94772 18 1.5 17.5523 1.5 17V9H7.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.5 9V3H18.5C19.0523 3 19.5 3.44772 19.5 4V9H13.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/dashboard',
    },
    {
      name: 'Calendar',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="23"
          viewBox="0 0 21 23"
          fill="none"
        >
          <path
            d="M19.5 9.5H1.5M14.5 1.5V5.5M6.5 1.5V5.5M6.3 21.5H14.7C16.3802 21.5 17.2202 21.5 17.862 21.173C18.4265 20.8854 18.8854 20.4265 19.173 19.862C19.5 19.2202 19.5 18.3802 19.5 16.7V8.3C19.5 6.61984 19.5 5.77976 19.173 5.13803C18.8854 4.57354 18.4265 4.1146 17.862 3.82698C17.2202 3.5 16.3802 3.5 14.7 3.5H6.3C4.61984 3.5 3.77976 3.5 3.13803 3.82698C2.57354 4.1146 2.1146 4.57354 1.82698 5.13803C1.5 5.77976 1.5 6.61984 1.5 8.3V16.7C1.5 18.3802 1.5 19.2202 1.82698 19.862C2.1146 20.4265 2.57354 20.8854 3.13803 21.173C3.77976 21.5 4.61984 21.5 6.3 21.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/calendar',
    },
    {
      name: 'History',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
        >
          <path
            d="M10 5V10L13 12M1.5 10C1.5 14.6944 5.30558 18.5 10 18.5C14.6944 18.5 18.5 14.6944 18.5 10C18.5 5.30558 14.6944 1.5 10 1.5C6.1 1.5 2.8 4.1 1.9 7.5M1.5 1.5V4.5M1.5 4.5H4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/history',
    },
    {
      name: 'Composer',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
        >
          <path
            d="M13.3232 1.67678C13.7476 1.25238 14.3167 1.01421 14.9107 1.01421C15.5047 1.01421 16.0738 1.25238 16.4982 1.67678C16.9226 2.10118 17.1607 2.67029 17.1607 3.26421C17.1607 3.85813 16.9226 4.42724 16.4982 4.85164L5.98973 15.3601L1.66071 16.4982L2.79885 12.1692L13.3232 1.67678Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/compose',
    },
    {
      name: 'Tags',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
        >
          <path
            d="M9.75 1.75H1.75V9.75C1.75 10.0075 1.8525 10.2545 2.034 10.436L9.314 17.716C9.568 17.97 9.946 17.97 10.2 17.716L17.716 10.2C17.97 9.946 17.97 9.568 17.716 9.314L10.436 2.034C10.2545 1.8525 10.0075 1.75 9.75 1.75Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M5.75 5.75H5.76"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/tags',
    },
    {
      name: 'Analytics',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="19"
          viewBox="0 0 20 19"
          fill="none"
        >
          <path
            d="M18.5 18H3.01111C2.48217 18 2.2177 18 2.01568 17.8971C1.83797 17.8065 1.69349 17.662 1.60294 17.4843C1.5 17.2823 1.5 17.0178 1.5 16.4889V1M18.5 4.77778L13.3676 9.91019C13.1806 10.0972 13.0871 10.1907 12.9793 10.2257C12.8844 10.2565 12.7823 10.2565 12.6874 10.2257C12.5796 10.1907 12.4861 10.0972 12.2991 9.91019L10.5343 8.14537C10.3472 7.95836 10.2537 7.86486 10.1459 7.82982C10.0511 7.79901 9.94892 7.79901 9.85407 7.82982C9.74625 7.86486 9.65275 7.95836 9.46574 8.14537L5.27778 12.3333M18.5 4.77778H14.7222M18.5 4.77778V8.55556"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/analytics',
    },
  ] satisfies MenuItemInterface[] as MenuItemInterface[];

  const secondMenu = [
    {
      name: 'Connections',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
        >
          <path
            d="M8.10829 12.1541C7.32292 12.9394 6.29977 13.3678 5.19114 13.3678C4.08251 13.3678 3.05936 12.9394 2.274 12.1541C1.48863 11.3687 1.06018 10.3456 1.06018 9.23697C1.06018 8.12833 1.48863 7.10519 2.274 6.31982L5.19114 3.40268C5.9765 2.61731 6.99965 2.18887 8.10829 2.18887C9.21692 2.18887 10.2401 2.61731 11.0254 3.40268C11.8108 4.18804 12.2392 5.21119 12.2392 6.31982C12.2392 7.42846 11.8108 8.4516 11.0254 9.23697M12.1541 8.10829C12.9394 7.32292 13.3678 6.29977 13.3678 5.19114C13.3678 4.08251 12.9394 3.05936 12.1541 2.274C11.3687 1.48863 10.3456 1.06018 9.23697 1.06018C8.12833 1.06018 7.10519 1.48863 6.31982 2.274L3.40268 5.19114C2.61731 5.9765 2.18887 6.99965 2.18887 8.10829C2.18887 9.21692 2.61731 10.2401 3.40268 11.0254C4.18804 11.8108 5.21119 12.2392 6.31982 12.2392C7.42846 12.2392 8.4516 11.8108 9.23697 11.0254"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/connections',
    },
    {
      name: 'Settings',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="21"
          viewBox="0 0 20 21"
          fill="none"
        >
          <path
            d="M7.82912 16.6429L8.31616 17.7383C8.46094 18.0644 8.69722 18.3414 8.99635 18.5358C9.29547 18.7303 9.64458 18.8337 10.0013 18.8337C10.3581 18.8337 10.7072 18.7303 11.0063 18.5358C11.3055 18.3414 11.5417 18.0644 11.6865 17.7383L12.1736 16.6429C12.3469 16.2542 12.6386 15.9302 13.0069 15.717C13.3776 15.5032 13.8063 15.4121 14.2319 15.4568L15.4236 15.5837C15.7783 15.6212 16.1363 15.555 16.4541 15.3931C16.772 15.2312 17.0361 14.9806 17.2143 14.6716C17.3928 14.3628 17.4778 14.0089 17.4591 13.6527C17.4403 13.2966 17.3186 12.9535 17.1087 12.6651L16.4032 11.6957C16.152 11.3479 16.0177 10.9293 16.0199 10.5003C16.0198 10.0725 16.1553 9.65562 16.4069 9.30959L17.1125 8.34014C17.3223 8.05179 17.444 7.70872 17.4628 7.35255C17.4815 6.99639 17.3965 6.64244 17.218 6.33366C17.0398 6.02469 16.7757 5.77407 16.4578 5.61218C16.14 5.4503 15.782 5.3841 15.4273 5.42162L14.2356 5.54847C13.81 5.59317 13.3813 5.50209 13.0106 5.28829C12.6415 5.07387 12.3498 4.74812 12.1773 4.35773L11.6865 3.26236C11.5417 2.9363 11.3055 2.65925 11.0063 2.46482C10.7072 2.27039 10.3581 2.16693 10.0013 2.16699C9.64458 2.16693 9.29547 2.27039 8.99635 2.46482C8.69722 2.65925 8.46094 2.9363 8.31616 3.26236L7.82912 4.35773C7.65656 4.74812 7.36485 5.07387 6.99579 5.28829C6.62513 5.50209 6.19634 5.59317 5.77079 5.54847L4.57542 5.42162C4.22069 5.3841 3.8627 5.4503 3.54485 5.61218C3.22699 5.77407 2.96293 6.02469 2.78468 6.33366C2.60619 6.64244 2.52116 6.99639 2.5399 7.35255C2.55864 7.70872 2.68034 8.05179 2.89023 8.34014L3.59579 9.30959C3.8474 9.65562 3.9829 10.0725 3.98282 10.5003C3.9829 10.9282 3.8474 11.345 3.59579 11.6911L2.89023 12.6605C2.68034 12.9489 2.55864 13.2919 2.5399 13.6481C2.52116 14.0043 2.60619 14.3582 2.78468 14.667C2.96311 14.9758 3.2272 15.2263 3.54501 15.3882C3.86282 15.55 4.22072 15.6163 4.57542 15.579L5.76708 15.4522C6.19264 15.4075 6.62143 15.4986 6.99208 15.7124C7.36252 15.9262 7.65559 16.252 7.82912 16.6429Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9.99985 13.0003C11.3806 13.0003 12.4999 11.881 12.4999 10.5003C12.4999 9.11961 11.3806 8.00033 9.99985 8.00033C8.61914 8.00033 7.49985 9.11961 7.49985 10.5003C7.49985 11.881 8.61914 13.0003 9.99985 13.0003Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/settings',
    },
    {
      name: 'Admin',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="21"
          viewBox="0 0 20 21"
          fill="none"
        >
          <path
            d="M10 2.16699L18.3334 5.50033V10.5003C18.3334 14.7671 14.8021 18.2684 10 19.8337C5.19793 18.2684 1.66669 14.7671 1.66669 10.5003V5.50033L10 2.16699Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7.08331 10.9167L9.16665 13L13.3333 8.83333"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/admin',
      role: ['ADMIN'],
    },
  ] satisfies MenuItemInterface[] as MenuItemInterface[];

  return {
    all: [...firstMenu, ...secondMenu],
    firstMenu,
    secondMenu,
  };
};

export const TopMenu: FC = () => {
  const { user } = useAuth();
  const { firstMenu, secondMenu } = useMenuItem();
  return (
    <>
      <div className="flex flex-1 flex-col minCustom:gap-[20px] custom:gap-[8px]">
        {firstMenu
          .filter((f) => {
            if (f.hide) return false;
            if (f.role) return f.role.includes(user?.role ?? 'USER');
            return true;
          })
          .map((item) => (
            <MenuItem
              path={item.path}
              label={item.name}
              icon={item.icon}
              key={item.name}
            />
          ))}
      </div>
      <div className="flex flex-col minCustom:gap-[20px] custom:gap-[8px]">
        {secondMenu
          .filter((f) => {
            if (f.hide) return false;
            if (f.role) return f.role.includes(user?.role ?? 'USER');
            return true;
          })
          .map((item) => (
            <MenuItem
              path={item.path}
              label={item.name}
              icon={item.icon}
              key={item.name}
            />
          ))}
      </div>
    </>
  );
};
