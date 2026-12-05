// /home/z/my-project/netamplify-app/tests/integration/ai-content.integration.test.ts
// NetAmplify — integration tests for the AI per-platform content flow.
//
// Covers the full HTTP path of the VLM rework:
//   - POST /api/postcards/:id/generate-ai-content (validation, auth, shapes)
//   - the publish fan-out applying options.aiContent.{title,body,tags} in
//     the worker (title override, empty-title fallback, tag stripping)
//   - POST /api/postcards/:id/suggest-schedule is GONE (404)
//
// The AI providers themselves are stubbed via a mocked AiService method
// (unit-level behavior of the real Z.ai/Gemini clients is covered in
// ai.service.test.ts; these tests verify the WIRING, not the vendors).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestApp, type TestApp, type MockAdapterConfig } from '../helpers/test-app';
import { PublishWorker } from '../../libraries/nestjs-libraries/src/queue/queue.worker';
import { AiService } from '../../libraries/nestjs-libraries/src/ai/ai.service';
import { ServiceError } from '../../libraries/nestjs-libraries/src/services/error.mapper';

describe('Integration: AI per-platform content (VLM rework)', () => {
  let test: TestApp;
  let worker: PublishWorker;
  let discordCfg: MockAdapterConfig;
  let devtoCfg: MockAdapterConfig;

  beforeEach(async () => {
    discordCfg = {
      platform: 'DISCORD',
      validateResult: {
        identity: { id: 'c', username: '#showcase' },
        credentials: { webhookUrl: 'https://discord.com/api/webhooks/1/a' },
      },
      publishResult: { id: 'msg-1', url: 'https://discord.com/channels/c/m' },
      publishCalls: [],
    };
    devtoCfg = {
      platform: 'DEVTO',
      validateResult: {
        identity: { id: '1', username: 'janedev' },
        credentials: { apiKey: 'mock' },
      },
      publishResult: { id: '99', url: 'https://dev.to/janedev/t-99' },
      publishCalls: [],
    };
    test = await createTestApp({ mockAdapters: [discordCfg, devtoCfg] });
    worker = test.app.get(PublishWorker);
  });

  afterEach(async () => {
    await test.close();
  });

  async function setupUserWithCard() {
    const auth = await test.signupAndLogin();
    const card = await test.createPostCard(auth.accessToken, {
      title: 'Launch Day',
      summary: 'We shipped v1',
      description: '<p>Big launch.</p>',
    });
    await test.request
      .post('/api/connections/discord')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ webhookUrl: 'https://discord.com/api/webhooks/1/a' });
    await test.request
      .post('/api/connections/devto')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ apiKey: 'mock' });
    return { auth, card };
  }

  // ==========================================================================
  // generate-ai-content endpoint wiring
  // ==========================================================================

  it('returns per-platform { title, body, tags } from the AiService', async () => {
    const { auth, card } = await setupUserWithCard();
    const ai = test.app.get(AiService);
    viMockGenerate(ai, {
      DISCORD: { title: '', body: 'casual discord copy', tags: ['dev', 'ai'] },
      DEVTO: { title: 'A Dev.to headline', body: 'markdown body', tags: [] },
    });

    const res = await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ platforms: ['DISCORD', 'DEVTO'] });

    expect(res.status).toBe(200);
    expect(res.body.content.DISCORD).toEqual({
      title: '',
      body: 'casual discord copy',
      tags: ['dev', 'ai'],
    });
    expect(res.body.content.DEVTO.title).toBe('A Dev.to headline');
  });

  it('passes title + summary + description + media to the AiService', async () => {
    const { auth, card } = await setupUserWithCard();
    const ai = test.app.get(AiService);
    const spy = viMockGenerate(ai, {
      DISCORD: { title: '', body: 'x', tags: [] },
    });

    await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ platforms: ['DISCORD'] });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Launch Day',
        summary: 'We shipped v1',
        description: '<p>Big launch.</p>',
        platforms: ['DISCORD'],
      }),
    );
  });

  it('rejects an empty platform list with 400', async () => {
    const { auth, card } = await setupUserWithCard();
    const res = await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ platforms: [] });
    expect(res.status).toBe(400);
  });

  it('requires auth (401) and ownership (404 for another user)', async () => {
    const { card } = await setupUserWithCard();
    const resNoAuth = await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .send({ platforms: ['DISCORD'] });
    expect(resNoAuth.status).toBe(401);

    const other = await test.signupAndLogin();
    const resOther = await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ platforms: ['DISCORD'] });
    expect(resOther.status).toBe(404);
  });

  it('propagates AiService failures as a 500 INTERNAL envelope (message hidden by design)', async () => {
    const { auth, card } = await setupUserWithCard();
    const ai = test.app.get(AiService);
    viSpyFailGenerate(ai, 'All AI writers failed. Gemini: down | GLM: down');

    const res = await test.request
      .post(`/api/postcards/${card.id}/generate-ai-content`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ platforms: ['DISCORD'] });
    // errorMapper intentionally hides INTERNAL messages from clients —
    // assert the envelope, not the vendor-failure detail.
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL');
    // No 200/content: generation definitely failed.
    expect(res.body.content).toBeUndefined();
  });

  // ==========================================================================
  // The old AI scheduling endpoint is GONE
  // ==========================================================================

  it('POST /api/postcards/:id/suggest-schedule no longer exists (404)', async () => {
    const { auth, card } = await setupUserWithCard();
    const res = await test.request
      .post(`/api/postcards/${card.id}/suggest-schedule`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ platforms: ['DISCORD'] });
    expect(res.status).toBe(404);
  });

  // ==========================================================================
  // Publish fan-out: worker applies options.aiContent (title + body + tags)
  // ==========================================================================

  it('worker publishes the AI body + tags and keeps the shared title when AI title is empty', async () => {
    const { auth, card } = await setupUserWithCard();
    const publishRes = await test.request
      .post(`/api/postcards/${card.id}/publish`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        platforms: [
          {
            platform: 'DISCORD',
            aiContent: { title: '', body: 'AI discord copy', tags: ['#ai', 'launch'] },
          },
        ],
        requestId: `ai-${Date.now()}-${Math.random()}`,
      });
    expect(publishRes.status).toBe(201);

    const job = test.queue._jobs[0];
    const targetId = publishRes.body.post.targets[0].id;
    await worker.processJob({ id: targetId, data: job.data as never } as never);

    expect(discordCfg.publishCalls).toHaveLength(1);
    const published = discordCfg.publishCalls![0];
    expect(published.body).toBe('AI discord copy');
    expect(published.hashtags).toEqual(['ai', 'launch']); // '#' stripped
    // Empty AI title → the shared PostCard title stays.
    expect(published.title).toBe('Launch Day');
  });

  it('worker overrides the title when the AI title is set', async () => {
    const { auth, card } = await setupUserWithCard();
    const publishRes = await test.request
      .post(`/api/postcards/${card.id}/publish`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        platforms: [
          {
            platform: 'DEVTO',
            aiContent: {
              title: 'SEO-Friendly Dev.to Headline',
              body: 'markdown body',
              tags: ['webdev'],
            },
          },
        ],
        requestId: `ai2-${Date.now()}-${Math.random()}`,
      });
    expect(publishRes.status).toBe(201);

    const job = test.queue._jobs[0];
    const targetId = publishRes.body.post.targets[0].id;
    await worker.processJob({ id: targetId, data: job.data as never } as never);

    expect(publishRes.body.post.targets[0].platform).toBe('DEVTO');
    expect(devtoCfg.publishCalls).toHaveLength(1);
    const captured = devtoCfg.publishCalls![0];
    expect(captured.title).toBe('SEO-Friendly Dev.to Headline');
    expect(captured.body).toBe('markdown body');
  });

  it('rejects aiContent with a >120 char title (schema)', async () => {
    const { auth, card } = await setupUserWithCard();
    const res = await test.request
      .post(`/api/postcards/${card.id}/publish`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        platforms: [
          {
            platform: 'DISCORD',
            aiContent: { title: 'T'.repeat(121), body: 'b', tags: [] },
          },
        ],
        requestId: `ai3-${Date.now()}`,
      });
    expect(res.status).toBe(400);
  });

  it('publishes the shared content when no aiContent is attached', async () => {
    const { auth, card } = await setupUserWithCard();
    const publishRes = await test.request
      .post(`/api/postcards/${card.id}/publish`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        platforms: [{ platform: 'DISCORD' }],
        requestId: `ai4-${Date.now()}-${Math.random()}`,
      });
    expect(publishRes.status).toBe(201);

    const job = test.queue._jobs[0];
    const targetId = publishRes.body.post.targets[0].id;
    await worker.processJob({ id: targetId, data: job.data as never } as never);

    expect(discordCfg.publishCalls).toHaveLength(1);
    const published = discordCfg.publishCalls![0];
    // Format-engine output (title from the card, body contains description).
    expect(published.title).toBe('Launch Day');
    expect(published.body).toContain('Big launch.');
  });
});

// ---------------------------------------------------------------------------
// Helpers — stub the AiService pipeline at the boundary (unit behavior of
// the real clients is covered in ai.service.test.ts).
// ---------------------------------------------------------------------------

function viMockGenerate(
  ai: AiService,
  map: Record<string, { title: string; body: string; tags: string[] }>,
) {
  return vi
    .spyOn(ai, 'generatePerPlatformContent')
    .mockResolvedValue(map as never);
}

function viSpyFailGenerate(ai: AiService, message: string) {
  // A ServiceError (not a plain Error) so the error mapper surfaces the
  // real message with HTTP 500 instead of the generic fallback.
  return vi.spyOn(ai, 'generatePerPlatformContent').mockRejectedValue(
    new ServiceError('INTERNAL', message),
  );
}
