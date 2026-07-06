import { globalBus } from "../events/index.js";

interface CacheEntry<T> {
  data: T;
  expires_at: number;
}

export class CacheService {
  private store = new Map<string, CacheEntry<unknown>>();
  private default_ttl_ms: number;

  constructor(ttl_ms = 60000) {
    this.default_ttl_ms = ttl_ms;
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expires_at) {
      this.store.delete(key);
      return undefined;
    }
    return entry.data as T;
  }

  set<T>(key: string, data: T, ttl_ms?: number): void {
    this.store.set(key, {
      data,
      expires_at: Date.now() + (ttl_ms ?? this.default_ttl_ms),
    });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  invalidate(pattern?: string): void {
    if (!pattern) {
      this.store.clear();
      return;
    }
    for (const key of this.store.keys()) {
      if (key.startsWith(pattern)) this.store.delete(key);
    }
  }

  memoize<A extends unknown[], R>(
    fn: (...args: A) => R,
    key_prefix: string,
    ttl_ms?: number,
  ): (...args: A) => R {
    const cache = this;
    return (...args: A): R => {
      const key = `${key_prefix}:${JSON.stringify(args)}`;
      const cached = cache.get<R>(key);
      if (cached !== undefined) return cached;
      const result = fn(...args);
      cache.set(key, result, ttl_ms);
      return result;
    };
  }
}

export const globalCache = new CacheService();

globalBus.on("discovery:models_fetched", (data: unknown) => {
  const d = data as { provider: string; models: unknown };
  globalCache.set(`discovery:${d.provider}`, d.models, 300000);
});

globalBus.on("health:check_complete", (data: unknown) => {
  const d = data as { provider: string; status: unknown };
  globalCache.set(`health:${d.provider}`, d.status, 30000);
});
