import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assetId } from './manifest'
import { OUTFIT_PIECES, OUTFIT_SLOTS, piecesInSlot } from '../sim/outfit'

/**
 * 衣服 / 发型资产的契约（issue #29 + PR #25 评审）：
 * 现成 CC0 蒙皮网格套在人物身上，靠的是「同一骨架 + 同一模型空间」；
 * 泥胎阶段不能自带颜色（颜色由 #31 上釉决定），但 UV 必须留着给上釉用。
 * 这些是纯数据检查，跑得快；视觉效果另由真浏览器截图取证。
 */

interface GlbJson {
  meshes: {
    name?: string
    primitives: { attributes: Record<string, number>; targets?: unknown[]; material?: number }[]
    extras?: { targetNames?: string[] }
  }[]
  skins?: { joints: number[] }[]
  nodes: { name?: string }[]
  materials?: unknown[]
  textures?: unknown[]
  images?: unknown[]
}

/** 仓库根：向上找 package.json，不把目录层级写进断言。 */
function repoRoot(): string {
  let dir = process.cwd()
  for (;;) {
    if (existsSync(resolve(dir, 'package.json'))) return dir
    const up = dirname(dir)
    if (up === dir) throw new Error('向上找不到 package.json，定位不到仓库根')
    dir = up
  }
}

/** 读 GLB 的 JSON 块。不走 GLTFLoader：这些是纯几何，node 里没有图片解码器也能读。 */
function glbJson(url: string): { json: GlbJson; bytes: number } {
  const path = resolve(repoRoot(), 'public', url)
  const buf = readFileSync(path)
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`不是 GLB：${url}`)
  const length = buf.readUInt32LE(12)
  return { json: JSON.parse(buf.subarray(20, 20 + length).toString('utf8')) as GlbJson, bytes: buf.byteLength }
}

function jointNames(json: GlbJson): string[] {
  const skin = json.skins?.[0]
  if (!skin) return []
  return skin.joints.map((i) => json.nodes[i]?.name ?? '')
}

function morphNames(json: GlbJson): string[] {
  return json.meshes[0]?.extras?.targetNames ?? []
}

const body = glbJson(assetId('body.clay').url)
const bodyJoints = new Set(jointNames(body.json))
const bodyMorphs = new Set(morphNames(body.json))

describe('衣服资产：与人物同骨架、同空间', () => {
  it('人物网格本身有骨骼与 morph（下面几条对比的基准）', () => {
    expect(bodyJoints.size).toBe(53)
    expect(bodyMorphs.size).toBeGreaterThan(0)
  })

  it('每个分件都有定义、注册了资产 id、文件存在', () => {
    for (const piece of OUTFIT_PIECES) {
      expect(piece.asset, `${piece.key} 缺 asset`).toBeTruthy()
      const entry = assetId(piece.asset)
      expect(entry.url).not.toBe('')
      expect(entry.license).toContain('CC0')
      expect(existsSync(resolve(repoRoot(), 'public', entry.url)), `${piece.key} 文件不在`).toBe(true)
    }
  })

  it('每个分件的骨骼与人物逐一同名：同名才绑得上同一骨架', () => {
    for (const piece of OUTFIT_PIECES) {
      const joints = jointNames(glbJson(assetId(piece.asset).url).json)
      expect(joints.length, `${piece.key} 没有蒙皮`).toBeGreaterThan(0)
      for (const name of joints) {
        expect(bodyJoints.has(name), `${piece.key} 的骨骼 ${name} 在人物上没有`).toBe(true)
      }
    }
  })

  it('每个分件都带蒙皮顶点属性（JOINTS_0 / WEIGHTS_0）', () => {
    for (const piece of OUTFIT_PIECES) {
      const prim = glbJson(assetId(piece.asset).url).json.meshes[0]?.primitives[0]
      expect(prim, `${piece.key} 没有网格`).toBeTruthy()
      expect(Object.keys(prim!.attributes)).toEqual(
        expect.arrayContaining(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']),
      )
    }
  })

  it('衣服的 morph 名都是人物上的名字：权重按名对齐，名字对不上就等于没跟随', () => {
    for (const piece of OUTFIT_PIECES) {
      const names = morphNames(glbJson(assetId(piece.asset).url).json)
      if (names.length === 0) continue // 发型不随体重变宽，可以一条都没有
      for (const name of names) {
        expect(bodyMorphs.has(name), `${piece.key} 的 morph ${name} 在人物上没有`).toBe(true)
      }
    }
  })

  it('每个分件压在 600 KB 预算内', () => {
    for (const piece of OUTFIT_PIECES) {
      const { bytes } = glbJson(assetId(piece.asset).url)
      expect(bytes, `${piece.key} 超预算`).toBeLessThanOrEqual(600 * 1024)
    }
  })
})

describe('衣服资产：泥胎契约（PR #25 评审）', () => {
  it('GLB 里没有材质与贴图：不能自带蓝 T 恤 / 枣红裙子的颜色', () => {
    for (const piece of OUTFIT_PIECES) {
      const json = glbJson(assetId(piece.asset).url).json
      expect(json.materials ?? [], `${piece.key} 还带材质`).toHaveLength(0)
      expect(json.textures ?? [], `${piece.key} 还带贴图`).toHaveLength(0)
      expect(json.images ?? [], `${piece.key} 还带图片`).toHaveLength(0)
      for (const prim of json.meshes[0].primitives) {
        expect(prim.material, `${piece.key} 的 primitive 还引用材质`).toBeUndefined()
      }
    }
  })

  it('TEXCOORD_0 必须留着：#31 上釉靠它把釉刷到衣服 / 头发上', () => {
    for (const piece of OUTFIT_PIECES) {
      const prim = glbJson(assetId(piece.asset).url).json.meshes[0].primitives[0]
      expect(prim.attributes.TEXCOORD_0, `${piece.key} 没有 UV`).toBeDefined()
    }
  })

  it('运行时统一挂泥胎材质（不是 GLB 自带贴图）', () => {
    const src = readFileSync(resolve(repoRoot(), 'src/render/outfitRig.ts'), 'utf8')
    expect(src).toContain('createClayMaterial()')
    // 行首严格匹配：把这一行注释掉不算「挂了泥胎材质」（红灯用）
    expect(src).toMatch(/^\s*mesh\.material = clayMaterial\s*$/m)
  })
})

describe('衣服资产：按槽位凑齐全身', () => {
  it('每个槽位至少两件可选（外套可以选 none）', () => {
    for (const slot of OUTFIT_SLOTS) {
      expect(piecesInSlot(slot.key).length, `${slot.key} 没得挑`).toBeGreaterThanOrEqual(2)
    }
  })
})
