import crypto from 'node:crypto';

/**
 * Ultra-fast In-Memory L1 Hot Cache with Tag-based Invalidation & ETag support.
 * Gives sub-millisecond reads for API endpoints and tracks hit/miss telemetry.
 */
class HotCache {
  constructor(maxEntries = 500) {
    this.store = new Map();
    this.tags = new Map();
    this.maxEntries = maxEntries;
    this.stats = {
      hits: 0,
      misses: 0,
      sets: 0,
      invalidations: 0,
      avgHitUs: 0,
    };
  }

  get(key) {
    const start = process.hrtime.bigint();
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.delete(key);
      this.stats.misses++;
      return null;
    }
    // LRU touch: move to end
    this.store.delete(key);
    this.store.set(key, entry);

    const elapsedUs = Number(process.hrtime.bigint() - start) / 1000;
    this.stats.hits++;
    this.stats.avgHitUs =
      this.stats.hits === 1
        ? elapsedUs
        : this.stats.avgHitUs * 0.9 + elapsedUs * 0.1;

    return entry;
  }

  set(key, value, { ttlMs = 30000, tags = [] } = {}) {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      this.delete(oldestKey);
    }

    const json = JSON.stringify(value);
    const etag = `"${crypto.createHash('md5').update(json).digest('hex').slice(0, 16)}"`;
    const entry = {
      value,
      json,
      etag,
      expiresAt: ttlMs > 0 ? Date.now() + ttlMs : null,
      createdAt: Date.now(),
      tags,
    };

    this.store.set(key, entry);
    for (const tag of tags) {
      if (!this.tags.has(tag)) this.tags.set(tag, new Set());
      this.tags.get(tag).add(key);
    }
    this.stats.sets++;
    return entry;
  }

  delete(key) {
    const entry = this.store.get(key);
    if (!entry) return;
    this.store.delete(key);
    for (const tag of entry.tags) {
      this.tags.get(tag)?.delete(key);
    }
  }

  invalidateTag(tag) {
    const keys = this.tags.get(tag);
    if (!keys) return 0;
    let count = 0;
    for (const key of keys) {
      this.store.delete(key);
      count++;
    }
    this.tags.delete(tag);
    this.stats.invalidations += count;
    return count;
  }

  invalidateTags(tags = []) {
    let total = 0;
    for (const tag of tags) total += this.invalidateTag(tag);
    return total;
  }

  clear() {
    this.store.clear();
    this.tags.clear();
    this.stats.invalidations++;
  }

  getStats() {
    const total = this.stats.hits + this.stats.misses;
    return {
      entries: this.store.size,
      hits: this.stats.hits,
      misses: this.stats.misses,
      hitRate: total > 0 ? Number(((this.stats.hits / total) * 100).toFixed(1)) : 100,
      avgHitLatencyMs: Number((this.stats.avgHitUs / 1000).toFixed(4)),
      invalidations: this.stats.invalidations,
    };
  }
}

export const hotCache = new HotCache(1000);

/**
 * Helper to serve cached JSON with ETag 304 support and X-Cache headers.
 */
export function cachedJson(req, res, { key, ttlMs = 30000, tags = [] }, loader) {
  const start = process.hrtime.bigint();
  let entry = hotCache.get(key);
  let cacheStatus = 'HIT';

  if (!entry) {
    cacheStatus = 'MISS';
    const data = loader();
    entry = hotCache.set(key, data, { ttlMs, tags });
  }

  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  res.setHeader('ETag', entry.etag);
  res.setHeader('X-Cache', cacheStatus);
  res.setHeader('X-Response-Time', `${elapsedMs.toFixed(2)}ms`);
  res.setHeader('Cache-Control', 'private, max-age=5, stale-while-revalidate=30');

  if (req.headers['if-none-match'] === entry.etag) {
    res.status(304).end();
    return;
  }

  res.type('application/json').send(entry.json);
}
