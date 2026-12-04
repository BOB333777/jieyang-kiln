import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ④ 衣服的会话行为：点击即落盘、换穿是覆盖、点「不穿」把字段删掉。
 * localStorage 用内存替身（外部边界才用替身，docs/testing.md）。
 */

function installStorage() {
  const map = new Map<string, string>()
  let writes = 0
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      writes++
      map.set(k, v)
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
  vi.stubGlobal('localStorage', storage)
  return {
    map,
    writes: () => writes,
    saved: () => JSON.parse(map.get('jieyang.taosu.save') ?? '{}'),
  }
}

async function freshModule() {
  vi.resetModules()
  return import('./session')
}

describe('会话：衣服阶段', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('点一件就穿上，并且立刻落盘（切标签也不丢）', async () => {
    const disk = installStorage()
    const { store } = await freshModule()
    store.setOutfit(2)
    expect(store.get().session.s4_outfit).toEqual({ id: 2 })
    expect(disk.saved().s4_outfit).toEqual({ id: 2 })
  })

  it('换穿另一件 = 覆盖，存档里只剩最后一件', async () => {
    installStorage()
    const { store } = await freshModule()
    store.setOutfit(1)
    store.setOutfit(5)
    expect(store.get().session.s4_outfit).toEqual({ id: 5 })
  })

  it('「不穿」把字段整个删掉，不是存一个 0', async () => {
    installStorage()
    const { store } = await freshModule()
    store.setOutfit(3)
    store.setOutfit(0)
    expect(store.get().session.s4_outfit).toBeUndefined()
    expect('s4_outfit' in store.get().session).toBe(false)
  })

  it('重复点当前这件不写盘（连点不该反复落盘）', async () => {
    const disk = installStorage()
    const { store } = await freshModule()
    store.setOutfit(4)
    const after = disk.writes()
    store.setOutfit(4)
    store.setOutfit(4)
    expect(disk.writes()).toBe(after)
  })

  it('未注册的 id 抛错，状态不动', async () => {
    installStorage()
    const { store } = await freshModule()
    expect(() => store.setOutfit(7)).toThrow('未注册的衣服：7')
    expect(store.get().session.s4_outfit).toBeUndefined()
  })

  it('读档：存档里穿的那件原样恢复', async () => {
    const disk = installStorage()
    const first = await freshModule()
    first.store.setOutfit(6)
    vi.resetModules()
    const second = await freshModule()
    expect(second.store.get().session.s4_outfit).toEqual({ id: 6 })
    expect(disk.saved().s4_outfit).toEqual({ id: 6 })
  })
})
