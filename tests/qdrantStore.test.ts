import { QdrantStore, cosineSimilarity } from '../src/storage/qdrant';

describe('QdrantStore (in-memory fallback)', () => {
  it('upserts and searches by cosine similarity', async () => {
    const store = await QdrantStore.connect({ dimension: 4 });
    await store.upsert({
      id: 'a',
      key: 'u:1',
      route: '/api/x',
      vector: [1, 0, 0, 0],
      payload: { status: 200, body: { ok: 1 }, createdAt: Date.now() },
    });
    const hit = await store.search([1, 0, 0, 0], 0.9);
    expect(hit).not.toBeNull();
    expect(hit?.entry.id).toBe('a');
  });

  it('honors route filtering', async () => {
    const store = await QdrantStore.connect({ dimension: 4 });
    await store.upsert({
      id: 'a', key: 'u', route: '/api/x',
      vector: [1, 0, 0, 0],
      payload: { status: 200, body: 1, createdAt: Date.now() },
    });
    const wrongRoute = await store.search([1, 0, 0, 0], 0.9, '/api/y');
    expect(wrongRoute).toBeNull();
    const rightRoute = await store.search([1, 0, 0, 0], 0.9, '/api/x');
    expect(rightRoute).not.toBeNull();
  });

  it('returns null below the threshold', async () => {
    const store = await QdrantStore.connect({ dimension: 4 });
    await store.upsert({
      id: 'a', key: 'u', route: '/api/x',
      vector: [1, 0, 0, 0],
      payload: { status: 200, body: 1, createdAt: Date.now() },
    });
    const hit = await store.search([0, 1, 0, 0], 0.99);
    expect(hit).toBeNull();
  });

  it('cosineSimilarity returns 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it('cosineSimilarity returns 1 for identical vectors', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });

  it('cosineSimilarity returns 0 for empty or mismatched vectors', () => {
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([1, 2], [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});
