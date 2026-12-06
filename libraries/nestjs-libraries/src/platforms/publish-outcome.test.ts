// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/publish-outcome.test.ts
// Vitest unit tests for the postflare Outcome/classify port
// (publish-outcome.ts): retryable-vs-fatal classification, Retry-After
// clamping, backoff math, and every PublishError branch.

import { describe, it, expect } from 'vitest';
import {
  classifyPublishError,
  clampRetryAfterSeconds,
  backoffDelaySeconds,
  isErrorClassRetryable,
  RETRY_AFTER_MIN_SECONDS,
  RETRY_AFTER_MAX_SECONDS,
} from './publish-outcome';
import { PublishError } from './adapter.interface';

const OPTS = { attempt: 0, maxAttempts: 3 };

describe('classifyPublishError — fatal classes (postflare fail)', () => {
  it('AUTH → fail (postflare "auth": account needs reconnect)', () => {
    const out = classifyPublishError(
      new PublishError('AUTH', 'token revoked'),
      OPTS,
    );
    expect(out.ok).toBe(false);
    expect(out.action).toBe('fail');
    expect(out.errorClass).toBe('AUTH');
    expect(out.message).toBe('token revoked');
  });

  it('VALIDATION → fail (postflare "invalid": the post itself is bad)', () => {
    const out = classifyPublishError(
      new PublishError('VALIDATION', 'tweet too long'),
      OPTS,
    );
    expect(out.ok).toBe(false);
    expect(out.action).toBe('fail');
    expect(out.errorClass).toBe('VALIDATION');
  });

  it('QUOTA → fail, never retried (budget cannot recover by waiting)', () => {
    const out = classifyPublishError(
      new PublishError('QUOTA', 'monthly budget exhausted'),
      OPTS,
    );
    expect(out.ok).toBe(false);
    expect(out.action).toBe('fail');
    expect(out.errorClass).toBe('QUOTA');
  });
});

describe('classifyPublishError — retryable classes (postflare retry)', () => {
  it('RATE → retry', () => {
    const out = classifyPublishError(
      new PublishError('RATE', 'slow down'),
      OPTS,
    );
    expect(out.ok).toBe(false);
    expect(out.action).toBe('retry');
    expect(out.errorClass).toBe('RATE');
  });

  it('RATE carries a clamped retryAfterSeconds when the adapter parsed one', () => {
    const out = classifyPublishError(
      new PublishError('RATE', 'slow down', undefined, 120),
      OPTS,
    );
    expect(out.ok).toBe(false);
    if (out.action === 'retry') {
      expect(out.retryAfterSeconds).toBe(120);
    } else {
      expect.unreachable('expected retry');
    }
  });

  it('NETWORK → retry (postflare "transient" pre-send)', () => {
    const out = classifyPublishError(
      new PublishError('NETWORK', 'connection reset'),
      OPTS,
    );
    expect(out.ok).toBe(false);
    expect(out.action).toBe('retry');
  });

  it('unknown error → retry while attempts remain (postflare unknown branch)', () => {
    const out = classifyPublishError(new Error('boom'), {
      attempt: 0,
      maxAttempts: 3,
    });
    expect(out.action).toBe('retry');
  });

  it('unknown error → fail when retries are exhausted', () => {
    const out = classifyPublishError(new Error('boom'), {
      attempt: 2,
      maxAttempts: 3,
    });
    expect(out.ok).toBe(false);
    expect(out.action).toBe('fail');
    expect(out.errorClass).toBe('UNKNOWN');
  });
});

describe('classifyPublishError — stale (postflare stale branch)', () => {
  it('target no longer in expected state → stale, no retry, no fail', () => {
    const out = classifyPublishError(new Error('anything'), {
      attempt: 0,
      maxAttempts: 3,
      targetInExpectedState: false,
    });
    expect(out.ok).toBe(false);
    expect(out.action).toBe('stale');
    expect(out.errorClass).toBe('UNKNOWN');
  });
});

describe('clampRetryAfterSeconds (postflare workflow.ts 5..600 clamp)', () => {
  it('keeps in-band values', () => {
    expect(clampRetryAfterSeconds(30)).toBe(30);
    expect(clampRetryAfterSeconds(600)).toBe(600);
    expect(clampRetryAfterSeconds(5)).toBe(RETRY_AFTER_MIN_SECONDS);
  });

  it('clamps below the minimum to 5', () => {
    expect(clampRetryAfterSeconds(1)).toBe(RETRY_AFTER_MIN_SECONDS);
  });

  it('clamps above the maximum to 600', () => {
    expect(clampRetryAfterSeconds(3600)).toBe(RETRY_AFTER_MAX_SECONDS);
  });

  it('returns undefined for absent / non-finite / non-positive input', () => {
    expect(clampRetryAfterSeconds(undefined)).toBeUndefined();
    expect(clampRetryAfterSeconds(0)).toBeUndefined();
    expect(clampRetryAfterSeconds(-10)).toBeUndefined();
    expect(clampRetryAfterSeconds(Number.NaN)).toBeUndefined();
  });
});

describe('backoffDelaySeconds (postflare 30 * 2^attempt)', () => {
  it('doubles per attempt: 30, 60, 120', () => {
    expect(backoffDelaySeconds(0)).toBe(30);
    expect(backoffDelaySeconds(1)).toBe(60);
    expect(backoffDelaySeconds(2)).toBe(120);
  });

  it('never goes negative', () => {
    expect(backoffDelaySeconds(-5)).toBe(30);
  });
});

describe('isErrorClassRetryable (postflare ProviderError.retryable)', () => {
  it('RATE, NETWORK and UNKNOWN are retryable', () => {
    expect(isErrorClassRetryable('RATE')).toBe(true);
    expect(isErrorClassRetryable('NETWORK')).toBe(true);
    expect(isErrorClassRetryable('UNKNOWN')).toBe(true);
  });

  it('AUTH, VALIDATION and QUOTA are not', () => {
    expect(isErrorClassRetryable('AUTH')).toBe(false);
    expect(isErrorClassRetryable('VALIDATION')).toBe(false);
    expect(isErrorClassRetryable('QUOTA')).toBe(false);
  });
});
