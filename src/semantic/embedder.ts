import { DEFAULT_SEMANTIC_DIMENSION } from '../config/defaults';

/**
 * Deterministic hashing embedder. Not a neural model — but produces a stable
 * `dimension`-length vector such that texts with overlapping tokens land
 * close in cosine space. Good enough for local dev, deduplication tests,
 * and CI where we can't pull down MiniLM weights.
 *
 * In production, callers can swap this with a real MiniLM (e.g. via
 * `@xenova/transformers`) by supplying their own vector at write time — the
 * cache API accepts a precomputed vector.
 */
export class Embedder {
  constructor(private dimension: number = DEFAULT_SEMANTIC_DIMENSION) {}

  embed(text: string): number[] {
    const vec = new Array<number>(this.dimension).fill(0);
    if (!text) return vec;
    const tokens = tokenize(text);
    for (const tok of tokens) {
      const h = hash32(tok);
      const idx = Math.abs(h) % this.dimension;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign;
    }
    // L2-normalize so cosine similarity is stable regardless of length.
    let norm = 0;
    for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    if (norm === 0) return vec;
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    return vec;
  }
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function hash32(s: string): number {
  // FNV-1a — cheap, deterministic, non-cryptographic.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}
