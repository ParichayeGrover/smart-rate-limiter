import { SemanticCache } from '../src/semantic/cache';

describe('SemanticCache', () => {
  it('returns null on lookup when nothing was stored', async () => {
    const cache = await SemanticCache.create({
      threshold: 0.5,
      routes: ['/api/search'],
      dimension: 64,
    });
    const hit = await cache.lookup('anything', '/api/search');
    expect(hit).toBeNull();
    await cache.close();
  });

  it('finds a similar entry after storing', async () => {
    const cache = await SemanticCache.create({
      threshold: 0.5,
      routes: ['/api/search'],
      dimension: 64,
    });
    await cache.store_('mumbai hotels india', '/api/search', 'user-1', {
      status: 200,
      body: { hits: ['Taj', 'Trident'] },
    });
    const hit = await cache.lookup('hotels in mumbai india', '/api/search');
    expect(hit).not.toBeNull();
    expect(hit?.entry.payload.body).toEqual({ hits: ['Taj', 'Trident'] });
    await cache.close();
  });

  it('scopes results by route', async () => {
    const cache = await SemanticCache.create({
      threshold: 0.5,
      routes: ['/api/search', '/api/recommend'],
      dimension: 64,
    });
    await cache.store_('coffee shops', '/api/search', 'u', { status: 200, body: 1 });
    const hit = await cache.lookup('coffee shops', '/api/recommend');
    expect(hit).toBeNull();
    await cache.close();
  });

  it('reports enabled routes', async () => {
    const cache = await SemanticCache.create({ routes: ['/api/search'] });
    expect(cache.isEnabledFor('/api/search')).toBe(true);
    expect(cache.isEnabledFor('/api/health')).toBe(false);
    await cache.close();
  });
});
