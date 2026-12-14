/**
 * Snapshot caching for upstream data.
 *
 * What is cached: normalized snapshots (domain data), keyed by upstream
 * resource — never HTTP representations. HTML / Markdown / JSON are rendered
 * per request from the same snapshot, so representations cannot contaminate
 * each other in this cache.
 *
 * Layers:
 *  - L1 `MemoryCacheStore`: per-isolate Map. Fast, but NOT durable or shared:
 *    an isolate can be evicted at any time and different requests may hit
 *    different isolates.
 *  - L2 `CloudflareCacheStore`: Workers Cache API (`caches.default`). Shared
 *    by isolates in one data centre, not globally. It is a no-op on
 *    `*.workers.dev` hostnames, so production needs a custom domain for L2.
 *
 * `SnapshotCache` adds TTLs, stale-if-error fallback and request coalescing.
 * Coalescing is deliberately per request: the Workers runtime forbids one
 * request from awaiting I/O started by another, so a SnapshotCache is created
 * per request while the stores (plain data) are shared by the isolate.
 * Concurrent requests that miss at the same moment may each hit the provider.
 */

import type { CacheEvent } from '../observability/log'

/** What a snapshot says about its own quality: dropped records and partial provider answers. Nothing when it does not say. */
const qualityOf = (value: unknown): Pick<CacheEvent, 'rejected' | 'partial'> => {
  const v = (value ?? {}) as { rejected?: unknown; partial?: unknown }
  return { ...(typeof v.rejected === 'number' ? { rejected: v.rejected } : {}), ...(v.partial === true ? { partial: true } : {}) }
}

export interface CacheEntry<T> {
  value: T
  /** Epoch ms when the value was fetched from the provider. */
  fetchedAt: number
}

export interface CacheStore {
  get<T>(key: string): Promise<CacheEntry<T> | null>
  /** `retainSeconds` is how long the store may keep the entry (TTL + stale window). */
  set<T>(key: string, entry: CacheEntry<T>, retainSeconds: number): Promise<void>
}

export class MemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, { entry: CacheEntry<unknown>; expiresAt: number }>()
  private readonly now: () => number
  private readonly maxEntries: number

  constructor(opts: { now?: () => number; maxEntries?: number } = {}) {
    this.now = opts.now ?? Date.now
    this.maxEntries = opts.maxEntries ?? 200
  }

  async get<T>(key: string) {
    const hit = this.entries.get(key)
    if (!hit) return null
    if (hit.expiresAt <= this.now()) {
      this.entries.delete(key)
      return null
    }
    return hit.entry as CacheEntry<T>
  }

  async set<T>(key: string, entry: CacheEntry<T>, retainSeconds: number) {
    this.entries.delete(key)
    this.entries.set(key, { entry, expiresAt: this.now() + retainSeconds * 1000 })
    // Insertion-ordered Map: drop the oldest entries first.
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!)
  }

  clear() {
    this.entries.clear()
  }
}

export class CloudflareCacheStore implements CacheStore {
  private readonly cache: Cache
  private readonly origin: string

  /** `origin` only namespaces keys; nothing is ever fetched from it. */
  constructor(cache: Cache, origin = 'https://snapshot-cache.finlive.internal') {
    this.cache = cache
    this.origin = origin
  }

  private url(key: string) {
    return `${this.origin}/${encodeURIComponent(key)}`
  }

  async get<T>(key: string) {
    const res = await this.cache.match(this.url(key))
    if (!res) return null
    try {
      return (await res.json()) as CacheEntry<T>
    } catch {
      return null
    }
  }

  async set<T>(key: string, entry: CacheEntry<T>, retainSeconds: number) {
    await this.cache.put(
      this.url(key),
      new Response(JSON.stringify(entry), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.ceil(retainSeconds)}` },
      }),
    )
  }
}

/** Reads from the first store that has the key; writes to all. Backfills faster layers on a hit. */
export class LayeredCacheStore implements CacheStore {
  private readonly layers: CacheStore[]
  constructor(layers: CacheStore[]) {
    this.layers = layers
  }

  async get<T>(key: string) {
    for (let i = 0; i < this.layers.length; i++) {
      const entry = await this.layers[i]!.get<T>(key).catch(() => null)
      if (entry) {
        for (let j = 0; j < i; j++) await this.layers[j]!.set(key, entry, 60).catch(() => {})
        return entry
      }
    }
    return null
  }

  async set<T>(key: string, entry: CacheEntry<T>, retainSeconds: number) {
    await Promise.all(this.layers.map((l) => l.set(key, entry, retainSeconds).catch(() => {})))
  }
}

export interface Snapshot<T> {
  value: T
  fetchedAt: string
  ageSeconds: number
  /** Served past its TTL because refreshing failed. */
  stale: boolean
  /** The refresh error when stale. */
  error: string | null
}

export interface SnapshotPolicy {
  ttlSeconds: number
  /** How long past the TTL a snapshot may still be served when the provider fails. */
  staleSeconds: number
}

export class SnapshotCache {
  private readonly store: CacheStore
  private readonly now: () => number
  private readonly inflight = new Map<string, Promise<CacheEntry<unknown>>>()
  private readonly onEvent: (e: CacheEvent) => void

  constructor(store: CacheStore, now: () => number = Date.now, onEvent: (e: CacheEvent) => void = () => {}) {
    this.store = store
    this.now = now
    this.onEvent = onEvent
  }

  async get<T>(key: string, policy: SnapshotPolicy, load: () => Promise<T>): Promise<Snapshot<T>> {
    const cached = await this.store.get<T>(key)
    const age = (e: CacheEntry<unknown>) => Math.max(0, (this.now() - e.fetchedAt) / 1000)

    if (cached && age(cached) < policy.ttlSeconds) {
      this.onEvent({ key, result: 'hit', ageSeconds: Math.round(age(cached)), ...qualityOf(cached.value) })
      return this.snapshot(cached, age(cached), false, null)
    }

    const joined = this.inflight.has(key)
    try {
      const fresh = (await this.refresh(key, policy, load)) as CacheEntry<T>
      this.onEvent({ key, result: joined ? 'coalesced' : 'miss', ...qualityOf(fresh.value) })
      return this.snapshot(fresh, age(fresh), false, null)
    } catch (error) {
      if (cached && age(cached) < policy.ttlSeconds + policy.staleSeconds) {
        this.onEvent({ key, result: 'stale', ageSeconds: Math.round(age(cached)), ...qualityOf(cached.value) })
        return this.snapshot(cached, age(cached), true, error instanceof Error ? error.message : String(error))
      }
      this.onEvent({ key, result: 'error' })
      throw error
    }
  }

  /** Remembers a short-lived marker (e.g. "this source just failed") in the shared store. */
  async mark(key: string, value: string, seconds: number) {
    await this.store.set(key, { value, fetchedAt: this.now() }, seconds).catch(() => {})
  }

  /** Reads a marker set with mark(), or null when absent or expired. */
  async peek(key: string): Promise<string | null> {
    const e = await this.store.get<string>(key).catch(() => null)
    return e ? e.value : null
  }

  private refresh<T>(key: string, policy: SnapshotPolicy, load: () => Promise<T>) {
    const pending = this.inflight.get(key)
    if (pending) return pending
    const p = (async () => {
      const value = await load()
      const entry: CacheEntry<T> = { value, fetchedAt: this.now() }
      await this.store.set(key, entry, policy.ttlSeconds + policy.staleSeconds)
      return entry as CacheEntry<unknown>
    })().finally(() => this.inflight.delete(key))
    this.inflight.set(key, p)
    return p
  }

  private snapshot<T>(entry: CacheEntry<T>, ageSeconds: number, stale: boolean, error: string | null): Snapshot<T> {
    return { value: entry.value, fetchedAt: new Date(entry.fetchedAt).toISOString(), ageSeconds: Math.round(ageSeconds), stale, error }
  }
}
