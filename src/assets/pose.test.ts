import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import pose from '../data/pose.json'
import { assetId } from './manifest'

/**
 * 姿势数据与人物骨架的契约：`src/data/pose.json` 里列出的每根骨都必须存在于
 * `body.clay` 的骨架里。数据表与资产脱节时，游戏里的表现就是「点了预设没反应」
 * （或运行时补零 delta 静默吞掉）。
 */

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

async function loadBody(): Promise<GLTF> {
  const path = resolve(repoRoot(), 'public', assetId('body.clay').url)
  const file = readFileSync(path)
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  return new Promise((resolveLoad, reject) => new GLTFLoader().parse(buffer, '', resolveLoad, reject))
}

function skeletonBoneNames(gltf: GLTF): string[] {
  const names: string[] = []
  gltf.scene.traverse((obj) => {
    const bone = obj as unknown as { isBone?: boolean; name: string }
    if (bone.isBone) names.push(bone.name)
  })
  return names
}

describe('姿势数据与人物骨架的契约', () => {
  it('pose.json 里每根骨都在 GLB 骨架里', async () => {
    const gltf = await loadBody()
    const names = new Set(skeletonBoneNames(gltf))
    expect(names.size).toBeGreaterThan(30)

    const presets = (pose as { presets: Record<string, { bones: Record<string, unknown> }> }).presets
    for (const [presetName, preset] of Object.entries(presets)) {
      for (const boneName of Object.keys(preset.bones)) {
        expect(names.has(boneName), `预设 ${presetName} 引用了骨架里没有的骨：${boneName}`).toBe(true)
      }
    }
  })

  it('每个非空预设都至少动一根骨', () => {
    const presets = (pose as { presets: Record<string, { bones: Record<string, unknown> }> }).presets
    for (const [presetName, preset] of Object.entries(presets)) {
      if (presetName === 'stand') continue
      expect(Object.keys(preset.bones).length, `预设 ${presetName} 一根骨都没动，等于站姿`).toBeGreaterThan(0)
    }
  })
})
