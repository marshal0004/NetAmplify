// /home/z/my-project/netamplify-app/apps/web/src/lib/best-times.test.ts
// NetAmplify Web — unit tests for the best-times reference data + peak
// window date math (Dialog #2).
//
// Run standalone with:
//   npx vitest run apps/web/src/lib/best-times.test.ts --config vitest.best-times.config.ts
// (the root vitest.config.ts excludes apps/frontend but not apps/web —
// actually it includes only libraries/**, apps/backend/**, tests/**, so this
// file needs its own tiny config; see vitest.best-times.config.ts.)

import { describe, it, expect } from 'vitest';
import {
  PLATFORM_BEST_TIMES,
  BEST_FOR_ALL,
  nextPeakDate,
  toDatetimeLocal,
} from './best-times';

describe('PLATFORM_BEST_TIMES reference data', () => {
  it('covers exactly the platforms NetAmplify can publish to', () => {
    const platforms = PLATFORM_BEST_TIMES.map((r) => r.platform).sort();
    expect(platforms).toEqual(
      [
        'DEVTO',
        'DISCORD',
        'FACEBOOK',
        'INSTAGRAM',
        'LINKEDIN',
        'TELEGRAM',
        'THREADS',
        'TWITTER',
        'TWITTER_COOKIE',
        'YOUTUBE',
      ].sort(),
    );
  });

  it('every row has valid day (0-6) and hour (0-23) machine values', () => {
    for (const row of PLATFORM_BEST_TIMES) {
      expect(row.peak.day).toBeGreaterThanOrEqual(0);
      expect(row.peak.day).toBeLessThanOrEqual(6);
      expect(row.peak.hour).toBeGreaterThanOrEqual(0);
      expect(row.peak.hour).toBeLessThanOrEqual(23);
      expect(row.bestDays.length).toBeGreaterThan(0);
      expect(row.bestTimes.length).toBeGreaterThan(0);
      expect(row.peakWindow.length).toBeGreaterThan(0);
    }
  });

  it('carries the user-supplied peak windows verbatim', () => {
    const byPlatform = new Map(PLATFORM_BEST_TIMES.map((r) => [r.platform, r]));
    expect(byPlatform.get('INSTAGRAM')!.peakWindow).toBe('Thu 9 AM');
    expect(byPlatform.get('FACEBOOK')!.peakWindow).toBe('Wed 9 AM');
    expect(byPlatform.get('YOUTUBE')!.peakWindow).toBe('Sun 10 AM');
    expect(byPlatform.get('LINKEDIN')!.peakWindow).toBe('Wed 4 PM');
    expect(byPlatform.get('TWITTER')!.peakWindow).toBe('Wed 9 AM');
    expect(byPlatform.get('THREADS')!.peakWindow).toBe('Thu 9 AM');
    expect(byPlatform.get('TELEGRAM')!.peakWindow).toBe('Tue 2 PM');
  });
});

describe('BEST_FOR_ALL cross-platform overlap slot', () => {
  it('is the researched Wed-12-PM overlap and does not collide with per-platform rows', () => {
    expect(BEST_FOR_ALL.platform).toBe('_ALL');
    expect(PLATFORM_BEST_TIMES.every((r) => r.platform !== BEST_FOR_ALL.platform)).toBe(
      true,
    );
    expect(BEST_FOR_ALL.peakWindow).toBe('Wed 12 PM');
    expect(BEST_FOR_ALL.bestDays).toBe('Tue–Wed');
    expect(BEST_FOR_ALL.bestTimes).toBe('12–6 PM');
    expect(BEST_FOR_ALL.peak).toEqual({ day: 3, hour: 12 }); // Wednesday noon
  });

  it('has valid machine day/hour values like every per-platform row', () => {
    expect(BEST_FOR_ALL.peak.day).toBeGreaterThanOrEqual(0);
    expect(BEST_FOR_ALL.peak.day).toBeLessThanOrEqual(6);
    expect(BEST_FOR_ALL.peak.hour).toBeGreaterThanOrEqual(0);
    expect(BEST_FOR_ALL.peak.hour).toBeLessThanOrEqual(23);
  });

  it('its peak date math is future-safe like the per-platform peaks', () => {
    const nows = [
      new Date(2026, 11, 5, 0, 0),
      new Date(2026, 11, 5, 23, 59),
      new Date(2027, 0, 15, 8, 15),
    ];
    for (const now of nows) {
      const d = nextPeakDate(BEST_FOR_ALL.peak.day, BEST_FOR_ALL.peak.hour, now);
      expect(d.getTime()).toBeGreaterThan(now.getTime());
      expect(d.getDay()).toBe(3); // always lands on a Wednesday
      expect(d.getHours()).toBe(12);
    }
  });

  it('rolls to next week when Wednesday noon just passed', () => {
    // Sat Dec 5 2026 13:00 → next Wednesday is Dec 9.
    const d = nextPeakDate(BEST_FOR_ALL.peak.day, BEST_FOR_ALL.peak.hour,
      new Date(2026, 11, 5, 13, 0));
    expect(d.getDate()).toBe(9);
    expect(d.getDay()).toBe(3);
  });
});

describe('nextPeakDate', () => {
  // Helper: a fixed "now" — Saturday 2026-12-05, 10:30 local.
  const saturday = new Date(2026, 11, 5, 10, 30);

  it('picks the next Thursday 9 AM from a Saturday (5 days ahead)', () => {
    // Dec 5 2026 is a Saturday; next Thursday is Dec 10.
    const d = nextPeakDate(4, 9, saturday); // Instagram peak
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(10);
    expect(d.getHours()).toBe(9);
    expect(d.getMinutes()).toBe(0);
    expect(d.getDay()).toBe(4);
  });

  it('uses TODAY when the peak hour is still ahead today', () => {
    // Saturday 10:30 → a Saturday 19:00 peak (Discord-style evening) is today.
    const d = nextPeakDate(6, 19, saturday);
    expect(d.getDate()).toBe(5);
    expect(d.getHours()).toBe(19);
  });

  it('rolls to NEXT WEEK when the slot just passed (<5 min ahead)', () => {
    // Saturday 10:30 → a Saturday 10:32 peak is <5 min away → next week.
    const d = nextPeakDate(6, 10, new Date(2026, 11, 5, 10, 30));
    expect(d.getDate()).toBe(12); // same day next week
    expect(d.getHours()).toBe(10);
  });

  it('rolls to next week when the slot already passed today', () => {
    // Saturday 10:30 → a Saturday 9:00 peak passed earlier today.
    const d = nextPeakDate(6, 9, saturday);
    expect(d.getDate()).toBe(12);
  });

  it('always returns a future date', () => {
    // Every platform peak, from several different "now"s, must be future.
    const nows = [
      new Date(2026, 11, 5, 0, 0),
      new Date(2026, 11, 5, 23, 59),
      new Date(2026, 5, 1, 12, 0),
      new Date(2027, 0, 15, 8, 15),
    ];
    for (const now of nows) {
      for (const row of PLATFORM_BEST_TIMES) {
        const d = nextPeakDate(row.peak.day, row.peak.hour, now);
        expect(d.getTime()).toBeGreaterThan(now.getTime());
      }
    }
  });

  it('handles Sunday peaks (day 0) from any weekday', () => {
    // Wed Dec 9 2026 → next Sunday Dec 13.
    const wed = new Date(2026, 11, 9, 15, 0);
    const d = nextPeakDate(0, 10, wed); // YouTube peak
    expect(d.getDate()).toBe(13);
    expect(d.getDay()).toBe(0);
  });
});

describe('toDatetimeLocal', () => {
  it('formats a Date as YYYY-MM-DDTHH:mm with zero padding', () => {
    expect(toDatetimeLocal(new Date(2026, 0, 5, 9, 7))).toBe(
      '2026-01-05T09:07',
    );
    expect(toDatetimeLocal(new Date(2026, 10, 25, 16, 0))).toBe(
      '2026-11-25T16:00',
    );
  });
});
