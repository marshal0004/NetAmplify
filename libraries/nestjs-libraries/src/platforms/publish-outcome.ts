// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/publish-outcome.ts
// NetAmplify — Publish outcome classification.
//
// Ported from postflare worker/workflow.ts (Outcome type + `classify`, lines
// 25-40 / 493-515) and worker/providers/errors.ts (`ProviderErrorKind`,
// `retryable` getter). Adapted to NetAmplify's `PublishError.errorClass`
// (AUTH | RATE | VALIDATION | NETWORK | QUOTA) and to BullMQ's job model
// (postflare's `step.sleep` backoff becomes a delayed re-enqueue in the
// worker — see queue.worker.ts).
//
// The core postflare semantics are preserved verbatim where they map:
//   retry  — nothing reached the platform (or it refused with 429):
//            safe to run again after a pause;
//   fail   — a definite refusal (invalid post, auth) or retries exhausted;
//   stale  — the target is no longer in the state the job assumed
//            (rescheduled/deleted/cancelled meanwhile): stop without
//            touching it.
// NetAmplify has no "check" (needs_check) state — adapters do not yet track
// commit-state (`commit.sent`/`accepted` in postflare's http.ts), so the
// ambiguous class cannot be produced truthfully. That is documented as the
// known limitation; the ErrorClass union is the honest boundary of what the
// current adapters report.

import { PublishError, type ErrorClass } from './adapter.interface';

/**
 * Result of evaluating one publish attempt (postflare `Outcome`, adapted):
 *
 *   retry — the publish certainly did not go through; run again after
 *           `retryAfterSeconds` ( honored from 429 Retry-After, clamped).
 *   fail  — permanent refusal (invalid content, revoked auth, quota) or
 *           retries exhausted: mark the target terminal.
 *   stale — the target changed state under the job (deleted/rescheduled/
 *           already-terminal): abandon the attempt without writing.
 */
export type PublishOutcome =
  | { ok: true }
  | {
      ok: false;
      action: 'retry' | 'fail' | 'stale';
      message: string;
      errorClass: ErrorClass | 'UNKNOWN';
      /** Postflare `pending.retryAfterSeconds` equivalent — 429 Retry-After. */
      retryAfterSeconds?: number;
    };

/** Postflare workflow.ts MAX_RETRIES: safe retries of a publish (30s, 60s, 120s apart in postflare; BullMQ attempts here). */
export const MAX_PUBLISH_RETRIES = 3;

/** Clamp for a platform-suggested Retry-After (postflare workflow.ts:153 — 5..600s). */
export const RETRY_AFTER_MIN_SECONDS = 5;
export const RETRY_AFTER_MAX_SECONDS = 600;

/** Postflare workflow.ts backoff base: 30 * 2^attempt seconds. */
export function backoffDelaySeconds(attempt: number): number {
  return 30 * 2 ** Math.max(0, attempt);
}

/**
 * Whether this ErrorClass may be retried (postflare errors.ts
 * `ProviderError.retryable`: transient || rate_limit — NetAmplify's
 * NETWORK || RATE). AUTH/VALIDATION/QUOTA are definite refusals.
 */
export function isErrorClassRetryable(errorClass: ErrorClass | 'UNKNOWN'): boolean {
  return errorClass === 'RATE' || errorClass === 'NETWORK' || errorClass === 'UNKNOWN';
}

/** Clamp a platform-suggested retry delay into the safe band (postflare workflow.ts:153). */
export function clampRetryAfterSeconds(seconds: number | undefined): number | undefined {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }
  return Math.min(Math.max(Math.round(seconds), RETRY_AFTER_MIN_SECONDS), RETRY_AFTER_MAX_SECONDS);
}

/**
 * Failure of a publish attempt → what to do next (postflare workflow.ts
 * `classify`, lines 493-515, adapted to PublishError.errorClass).
 *
 * `sentState` mirrors postflare's `commit.sent`/`accepted` distinction as far
 * as NetAmplify can observe it: adapters do not report it, so callers pass
 * `null` (unknown) and NETWORK/unknown errors remain retryable — the honest
 * mapping of postflare's "unknown before the create call" branch, since
 * NetAmplify adapters throw before any platform state can be confirmed.
 */
export function classifyPublishError(
  err: unknown,
  options: {
    /** 0-based attempt number that just failed. */
    attempt: number;
    /** Max attempts allowed (BullMQ job.opts.attempts). */
    maxAttempts: number;
    /** Whether the target is still in the state the job assumed (else stale). */
    targetInExpectedState?: boolean;
  },
): PublishOutcome {
  const { attempt, maxAttempts, targetInExpectedState = true } = options;

  if (!targetInExpectedState) {
    // postflare `stale`: the post was edited/resolved/deleted meanwhile —
    // this attempt stops without touching the target.
    return {
      ok: false,
      action: 'stale',
      message: 'Target no longer in expected state (deleted, rescheduled or already terminal)',
      errorClass: 'UNKNOWN',
    };
  }

  const message = err instanceof Error ? err.message : String(err);

  if (err instanceof PublishError) {
    switch (err.errorClass) {
      // postflare "auth" → fail ("Account needs to be reconnected").
      case 'AUTH':
        return { ok: false, action: 'fail', message, errorClass: 'AUTH' };
      // postflare "invalid" → fail (the post itself is invalid).
      case 'VALIDATION':
        return { ok: false, action: 'fail', message, errorClass: 'VALIDATION' };
      // NetAmplify-specific: quota exhaustion → fail (marked SKIPPED by the
      // worker; never retried — the budget cannot recover by waiting).
      case 'QUOTA':
        return { ok: false, action: 'fail', message, errorClass: 'QUOTA' };
      // postflare "rate_limit" → retry ("a refusal: nothing was created"),
      // with the platform's Retry-After honored when provided.
      case 'RATE':
        return {
          ok: false,
          action: 'retry',
          message,
          errorClass: 'RATE',
          ...(err.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: clampRetryAfterSeconds(err.retryAfterSeconds) }
            : {}),
        };
      // postflare "transient" (pre-send) → retry.
      case 'NETWORK':
        return { ok: false, action: 'retry', message, errorClass: 'NETWORK' };
    }
  }

  // Unknown exception (a bug, an unexpected response shape): postflare
  // retries it while nothing was created. Retries exhausted → fail.
  if (attempt + 1 >= maxAttempts) {
    return { ok: false, action: 'fail', message, errorClass: 'UNKNOWN' };
  }
  return { ok: false, action: 'retry', message, errorClass: 'UNKNOWN' };
}
