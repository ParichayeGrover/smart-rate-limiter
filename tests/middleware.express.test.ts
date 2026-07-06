import express from 'express';
import request from 'supertest';
import { rateLimiter } from '../src/middleware/rateLimiter';

function makeApp(opts: Parameters<typeof rateLimiter>[0]) {
  const app = express();
  app.use(express.json());
  const mw = rateLimiter(opts);
  app.use(mw as unknown as express.RequestHandler);
  app.get('/api/search', (_req, res) => res.json({ ok: true }));
  app.get('/api/health', (_req, res) => res.json({ ok: 'health' }));
  return { app, mw };
}

describe('express integration', () => {
  it('sets rate-limit headers', async () => {
    const { app, mw } = makeApp({ max: 5, window: '1m' });
    const r = await request(app).get('/api/search');
    expect(r.status).toBe(200);
    expect(r.headers['x-ratelimit-limit']).toBe('5');
    expect(r.headers['x-ratelimit-remaining']).toBe('4');
    expect(r.headers['x-ratelimit-reset']).toBeDefined();
    await mw.close();
  });

  it('denies with 429 after capacity is used', async () => {
    const { app, mw } = makeApp({ max: 2, window: '1m' });
    await request(app).get('/api/search');
    await request(app).get('/api/search');
    const r = await request(app).get('/api/search');
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();
    await mw.close();
  });

  it('respects per-route cost weighting (cost=0 skips)', async () => {
    const { app, mw } = makeApp({ max: 1, window: '1m', routeCost: { '/api/health': 0 } });
    await request(app).get('/api/search'); // consumes
    const denied = await request(app).get('/api/search');
    expect(denied.status).toBe(429);
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    await mw.close();
  });

  it('applies per-tier limits', async () => {
    const { app, mw } = makeApp({
      max: 1,
      window: '1m',
      tiers: {
        free: { max: 1, window: '1m' },
        pro: { max: 5, window: '1m' },
      },
      identifyTier: (req) => (req.headers['x-plan'] as string) || 'free',
    });

    const freeOne = await request(app).get('/api/search');
    const freeDenied = await request(app).get('/api/search');
    expect(freeOne.status).toBe(200);
    expect(freeDenied.status).toBe(429);

    const proReq = await request(app).get('/api/search').set('x-plan', 'pro');
    expect(proReq.status).toBe(200);
    await mw.close();
  });

  it('invokes onRequest and onLimitReached callbacks', async () => {
    const onRequest = jest.fn();
    const onLimitReached = jest.fn();
    const { app, mw } = makeApp({ max: 1, window: '1m', onRequest, onLimitReached });

    await request(app).get('/api/search');
    await request(app).get('/api/search');
    expect(onRequest).toHaveBeenCalled();
    expect(onLimitReached).toHaveBeenCalled();
    await mw.close();
  });

  it('supports semantic caching', async () => {
    const app = express();
    app.use(express.json());
    let handlerCalls = 0;
    const mw = rateLimiter({
      max: 100,
      window: '1m',
      semanticCache: {
        threshold: 0.5,
        routes: ['/api/search'],
        dimension: 64,
      },
    });
    app.use(mw as unknown as express.RequestHandler);
    app.get('/api/search', (_req, res) => {
      handlerCalls += 1;
      res.json({ ok: true, hits: ['a', 'b'] });
    });

    await request(app).get('/api/search?q=mumbai+hotels');
    const cached = await request(app).get('/api/search?q=hotels+mumbai');
    expect(handlerCalls).toBe(1);
    expect(cached.headers['x-cache-hit']).toBe('true');
    await mw.close();
  });
});
