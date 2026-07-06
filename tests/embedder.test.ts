import { Embedder } from '../src/semantic/embedder';
import { cosineSimilarity } from '../src/storage/qdrant';

describe('Embedder', () => {
  const e = new Embedder(128);

  it('produces normalized vectors of the requested dimension', () => {
    const v = e.embed('hotels in mumbai');
    expect(v.length).toBe(128);
    const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('scores semantically similar text high', () => {
    const a = e.embed('hotels in mumbai');
    const b = e.embed('mumbai hotels');
    const c = e.embed('completely unrelated text about frogs');
    expect(cosineSimilarity(a, b)).toBeGreaterThan(cosineSimilarity(a, c));
  });

  it('returns a zero vector for empty input', () => {
    const v = e.embed('');
    expect(v.every((n) => n === 0)).toBe(true);
  });
});
