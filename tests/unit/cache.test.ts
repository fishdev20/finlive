import { cacheNamespace } from '../../worker/services'
import { describe, expect, it, vi } from 'vitest'
import { LayeredCacheStore, MemoryCacheStore, SnapshotCache } from '../../worker/cache/cache'

const policy = { ttlSeconds: 10, staleSeconds: 60 }

function setup() {
  let now = 1_000_000
  const store = new MemoryCacheStore({ now: () => now })
  const cache = new SnapshotCache(store, () => now)
  return { cache, store, advance: (s: number) => (now += s * 1000) }
}

describe('SnapshotCache', () => {
  it('serves from cache within the TTL', async () => {
    const { cache, advance } = setup()
    const load = vi.fn(async () => 'v1')
    await cache.get('k', policy, load)
    advance(9)
    const snap = await cache.get('k', policy, load)
    expect(load).toHaveBeenCalledTimes(1)
    expect(snap).toMatchObject({ value: 'v1', stale: false, ageSeconds: 9, error: null })
  })

  it('refreshes after the TTL', async () => {
    const { cache, advance } = setup()
    const load = vi.fn().mockResolvedValueOnce('v1').mockResolvedValueOnce('v2')
    await cache.get('k', policy, load)
    advance(11)
    expect((await cache.get('k', policy, load)).value).toBe('v2')
  })

  it('falls back to a stale snapshot when the refresh fails, and says so', async () => {
    const { cache, advance } = setup()
    await cache.get('k', policy, async () => 'v1')
    advance(30)
    const snap = await cache.get('k', policy, async () => {
      throw new Error('upstream down')
    })
    expect(snap).toMatchObject({ value: 'v1', stale: true, error: 'upstream down', ageSeconds: 30 })
  })

  it('throws when the snapshot is older than TTL + stale window', async () => {
    const { cache, advance } = setup()
    await cache.get('k', policy, async () => 'v1')
    advance(71)
    await expect(cache.get('k', policy, async () => Promise.reject(new Error('down')))).rejects.toThrow('down')
  })

  it('throws when there is nothing to fall back on', async () => {
    const { cache } = setup()
    await expect(cache.get('k', policy, async () => Promise.reject(new Error('down')))).rejects.toThrow('down')
  })

  it('coalesces concurrent misses into one upstream call', async () => {
    const { cache } = setup()
    let resolve!: (v: string) => void
    const load = vi.fn(() => new Promise<string>((r) => (resolve = r)))
    const a = cache.get('k', policy, load)
    const b = cache.get('k', policy, load)
    await Promise.resolve()
    await Promise.resolve()
    resolve('v')
    expect((await a).value).toBe('v')
    expect((await b).value).toBe('v')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('keeps keys independent', async () => {
    const { cache } = setup()
    await cache.get('a', policy, async () => 1)
    expect((await cache.get('b', policy, async () => 2)).value).toBe(2)
  })
})

describe('MemoryCacheStore', () => {
  it('expires entries and evicts the oldest beyond maxEntries', async () => {
    let now = 0
    const store = new MemoryCacheStore({ now: () => now, maxEntries: 2 })
    await store.set('a', { value: 1, fetchedAt: 0 }, 10)
    await store.set('b', { value: 2, fetchedAt: 0 }, 10)
    await store.set('c', { value: 3, fetchedAt: 0 }, 10)
    expect(await store.get('a')).toBeNull()
    expect(await store.get('c')).not.toBeNull()
    now = 11_000
    expect(await store.get('c')).toBeNull()
  })
})

describe('LayeredCacheStore', () => {
  it('reads through layers and backfills the faster one', async () => {
    const l1 = new MemoryCacheStore()
    const l2 = new MemoryCacheStore()
    await l2.set('k', { value: 'x', fetchedAt: 1 }, 60)
    const layered = new LayeredCacheStore([l1, l2])
    expect(await layered.get('k')).toEqual({ value: 'x', fetchedAt: 1 })
    expect(await l1.get('k')).toEqual({ value: 'x', fetchedAt: 1 })
  })

  it('treats a failing layer as a miss', async () => {
    const broken = { get: async () => Promise.reject(new Error('x')), set: async () => Promise.reject(new Error('x')) }
    const l2 = new MemoryCacheStore()
    const layered = new LayeredCacheStore([broken, l2])
    await layered.set('k', { value: 1, fetchedAt: 0 }, 60)
    expect(await layered.get('k')).toEqual({ value: 1, fetchedAt: 0 })
  })
})

describe('cacheNamespace', () => {
  const prod = { baseUrl: 'https://rata.digitraffic.fi/api/v1', hslRealtimeBaseUrl: 'https://realtime.hsl.fi', digitransitUrl: 'https://api.digitransit.fi/routing/v2/hsl/gtfs/v1' }
  it('separates deployments pointing at different upstreams', () => {
    expect(cacheNamespace(prod)).toBe(cacheNamespace({ ...prod }))
    expect(cacheNamespace(prod)).not.toBe(cacheNamespace({ ...prod, hslRealtimeBaseUrl: 'http://127.0.0.1:4599' }))
    expect(cacheNamespace(prod)).not.toBe(cacheNamespace({ ...prod, baseUrl: 'http://127.0.0.1:4599/api/v1' }))
  })
  it('is URL-safe', () => {
    expect(cacheNamespace(prod)).toMatch(/^[0-9a-z]+$/)
  })
})
