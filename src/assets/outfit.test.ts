import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assetId } from './manifest'
import { OUTFITS } from '../sim/outfit'

/**
 * 衣服资产的契约（issue #29）：现成 CC0 衣服套在人物身上，靠的是「同一骨架 + 同一模型空间」。
 * 这条一旦不成立，表现是衣服飘在原地、或者穿在身体旁边——只有真浏览器能看出来，
 * 所以在这里把资产本身的三个前提钉住。
 */

interface GlbJson {
  meshes: { name?: string; primitives: { attributes: Record<string, number>; targets?: unknown[] }[]; extras?: { targetNames?: string[] } }[]
  skins?: { joints: number[] }[]
  nodes: { name?: string }[]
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

/** 读 GLB 的 JSON 块。不走 GLTFLoader：这些文件带贴图，node 里没有图片解码器。 */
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

  it('每件衣服都有定义、注册了资产 id、文件存在', () => {
    for (const def of OUTFITS) {
      expect(def.asset, `${def.key} 缺 asset`).toBeTruthy()
      const entry = assetId(def.asset)
      expect(entry.url).not.toBe('')
      expect(entry.license).toContain('CC0')
      expect(existsSync(resolve(repoRoot(), 'public', entry.url)), `${def.key} 文件不在`).toBe(true)
    }
  })

  it('每件衣服的骨骼与人物逐一同名：同名才绑得上同一骨架', () => {
    for (const def of OUTFITS) {
      const joints = jointNames(glbJson(assetId(def.asset).url).json)
      expect(joints.length, `${def.key} 没有蒙皮`).toBeGreaterThan(0)
      for (const name of joints) {
        expect(bodyJoints.has(name), `${def.key} 的骨骼 ${name} 在人物上没有`).toBe(true)
      }
    }
  })

  it('每件衣服都带蒙皮顶点属性（JOINTS_0 / WEIGHTS_0）', () => {
    for (const def of OUTFITS) {
      const prim = glbJson(assetId(def.asset).url).json.meshes[0]?.primitives[0]
      expect(prim, `${def.key} 没有网格`).toBeTruthy()
      expect(Object.keys(prim!.attributes)).toEqual(
        expect.arrayContaining(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']),
      )
    }
  })

  it('衣服的 morph 名都是人物上的名字：权重按名对齐，名字对不上就等于没跟随', () => {
    for (const def of OUTFITS) {
      const names = morphNames(glbJson(assetId(def.asset).url).json)
      expect(names.length, `${def.key} 一条 morph 都没有`).toBeGreaterThan(0)
      for (const name of names) {
        expect(bodyMorphs.has(name), `${def.key} 的 morph ${name} 在人物上没有`).toBe(true)
      }
    }
  })

  it('体重与肌肉这几条必须在：换体型时衣服要跟着宽窄', () => {
    for (const def of OUTFITS) {
      const names = new Set(morphNames(glbJson(assetId(def.asset).url).json))
      for (const need of ['weight_min', 'weight_max', 'muscle_min', 'muscle_max']) {
        expect(names.has(need), `${def.key} 缺 ${need}`).toBe(true)
      }
    }
  })

  it('每件压在 500 KB 预算内（开发计划 §4 的资产策略）', () => {
    for (const def of OUTFITS) {
      const { bytes } = glbJson(assetId(def.asset).url)
      expect(bytes, `${def.key} 超预算`).toBeLessThanOrEqual(500 * 1024)
    }
  })
})
