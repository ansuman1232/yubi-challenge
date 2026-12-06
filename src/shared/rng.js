// Deterministic string-seeded PRNG (xmur3 hash -> sfc32). Same seed => same stream,
// in any process, which is what lets any worker regenerate any shard independently.
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function sfc32(a, b, c, d) {
  return () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) {
    const h = xmur3(String(seed));
    this.next = sfc32(h(), h(), h(), h());
    for (let i = 0; i < 12; i++) this.next(); // warm-up
  }
  random() { return this.next(); }
  randint(lo, hi) { return lo + Math.floor(this.random() * (hi - lo + 1)); }
  choice(arr) { return arr[Math.floor(this.random() * arr.length)]; }
  /** k distinct indices from [0, n) (partial Fisher-Yates). */
  sample(n, k) {
    const idx = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < k; i++) {
      const j = i + Math.floor(this.random() * (n - i));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx.slice(0, k);
  }
}
