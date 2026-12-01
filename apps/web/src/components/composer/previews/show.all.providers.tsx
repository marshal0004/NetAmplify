'use client';

// NetAmplify Web — ShowAllProviders (M5 preview switcher).
//
// Ported from postiz
// apps/frontend/src/components/new-launch/providers/show.all.providers.tsx +
// the channel chips of new-launch/select.current.tsx + the provider box of
// providers/high.order.provider.tsx — the composition pattern:
//   - a Providers list (identifier → preview component); postiz registers
//     40+, NetAmplify registers exactly the 10 platforms (X once)
//   - one preview visible at a time: the chips switch `current`, the
//     matching provider renders inside the postiz provider box
//     ('border border-borderPreview rounded-[12px] shadow-previewShadow')
//   - current === 'global' renders the GeneralPreviewComponent with
//     maximumCharacters 100000000, exactly postiz's global branch
//   - empty content shows postiz's "Start writing your post for a preview"
// Adaptations (see ADAPTATIONS.md "M5"):
//   - the launch store (zustand) → props from the composer modal
//     (selectedIntegrations/current/setCurrent/chars/value/title)
//   - each provider's maximumCharacters comes from the NetAmplify backend
//     PLATFORM_CONFIG (lib/platforms.ts), not postiz's per-provider numbers
//   - withProvider's settings forms / createPortal #social-settings /
//     AutomationSelect / InternalChannels are postiz channel settings with
//     no NetAmplify surface — dropped (the composer is preview-only)
//   - the chips render the platform mark alone (NetAmplify connections have
//     no account avatar — M3 calendar precedent) and no remove X (the
//     picker owns selection)

import { FC } from 'react';
import clsx from 'clsx';
import { GlobalIcon } from '@/components/ui/icons';
import { PlatformIcon, isBrandMark } from '@/components/PlatformIcon';
import { LinkedinPreview } from './linkedin.preview';
import { XPreview } from './x.preview';
import { DiscordPreview } from './discord.provider';
import { TelegramPreview } from './telegram.provider';
import { BlueskyPreview } from './bluesky.provider';
import { DevtoPreview } from './devto.provider';
import { FacebookPreview } from './facebook.preview';
import { InstagramPreview } from './instagram.preview';
import { YoutubePreview } from './youtube.preview';
import { ThreadsPreview } from './threads.provider';
import { GeneralPreviewComponent } from './general.preview';
import {
  IntegrationContext,
  type ComposerIntegration,
} from './integration.context';

type PreviewComponent = FC<{ maximumCharacters?: number }>;

export const Providers: {
  identifier: string;
  component: PreviewComponent;
}[] = [
  {
    identifier: 'linkedin',
    component: LinkedinPreview,
  },
  {
    identifier: 'discord',
    component: DiscordPreview,
  },
  {
    identifier: 'devto',
    component: DevtoPreview,
  },
  {
    identifier: 'telegram',
    component: TelegramPreview,
  },
  {
    identifier: 'bluesky',
    component: BlueskyPreview,
  },
  {
    identifier: 'x',
    component: XPreview,
  },
  {
    identifier: 'facebook',
    component: FacebookPreview,
  },
  {
    identifier: 'instagram',
    component: InstagramPreview,
  },
  {
    identifier: 'youtube',
    component: YoutubePreview,
  },
  {
    identifier: 'threads',
    component: ThreadsPreview,
  },
];

export const Empty: FC = () => {
  return null;
};

export const ShowAllProviders: FC<{
  selectedIntegrations: ComposerIntegration[];
  current: string;
  setCurrent: (id: string) => void;
  /** connection id → char limit (lib/platforms.ts PLATFORMS values) */
  chars: Record<string, number>;
  title?: string;
  value: Array<{
    content: string;
    id?: string;
    image?: Array<{ path: string; id: string }>;
  }>;
}> = ({
  selectedIntegrations,
  current,
  setCurrent,
  chars,
  title,
  value,
}) => {
  const currentIntegration = selectedIntegrations.find(
    (p) => p.id === current
  );

  const { component: ProviderComponent } =
    Providers.find(
      (provider) => provider.identifier === currentIntegration?.identifier
    ) || { component: Empty };

  return (
    <div className="w-full flex flex-col flex-1 gap-[8px]">
      {/* the chips that switch the preview in view (select.current.tsx) */}
      <div className="select-none w-full z-[100] mobile:static mobile:px-0">
        <div
          className={clsx(
            'flex gap-[6px] mobile:gap-[4px] w-full overflow-x-auto scrollbar scrollbar-thumb-tableBorder scrollbar-track-secondary mobile:scrollbar-none'
          )}
        >
          <div
            onClick={() => setCurrent('global')}
            title="Global preview"
            className={clsx(
              'cursor-pointer flex gap-[8px] rounded-[8px] w-[40px] h-[40px] mobile:w-[44px] mobile:h-[44px] mobile:shrink-0 justify-center items-center bg-newBgLineColor mobile:bg-newSettings',
              current !== 'global'
                ? 'text-[#A3A3A3]'
                : 'border mobile:border-[1.5px] border-[#FC69FF] text-[#FC69FF]'
            )}
          >
            <div>
              <GlobalIcon className="mobile:w-[24px] mobile:h-[24px]" />
            </div>
          </div>
          {selectedIntegrations.map((integration) => (
            <div
              onClick={() => setCurrent(integration.id)}
              key={integration.id}
              title={integration.name}
              className={clsx(
                'border mobile:border-[1.5px] cursor-pointer relative flex gap-[8px] h-[40px] mobile:h-[44px] mobile:shrink-0 rounded-[8px] items-center bg-newBgLineColor mobile:bg-newSettings justify-center',
                isBrandMark(integration.identifier)
                  ? 'px-[6px] shrink-0'
                  : 'w-[40px] mobile:w-[44px]',
                current === integration.id
                  ? 'border-[#FC69FF] text-[#FC69FF]'
                  : 'border-transparent'
              )}
            >
              <PlatformIcon
                identifier={integration.identifier}
                size={26}
                iconClassName="min-w-[26px] min-h-[26px] rounded-[6px]"
              />
            </div>
          ))}
        </div>
      </div>

      <IntegrationContext.Provider
        value={{
          integration:
            currentIntegration ||
            selectedIntegrations?.[0] ||
            undefined,
          allIntegrations: selectedIntegrations,
          current,
          title,
          value,
        }}
      >
        {!value?.[0]?.content?.length ? (
          <div className="border border-borderPreview rounded-[12px] shadow-previewShadow p-[15px]">
            Start writing your post for a preview
          </div>
        ) : (
          <div className="border border-borderPreview rounded-[12px] shadow-previewShadow overflow-hidden">
            {current === 'global' ? (
              <GeneralPreviewComponent maximumCharacters={100000000} />
            ) : (
              <ProviderComponent
                maximumCharacters={
                  currentIntegration ? chars?.[currentIntegration.id] : 0
                }
              />
            )}
          </div>
        )}
      </IntegrationContext.Provider>
    </div>
  );
};
