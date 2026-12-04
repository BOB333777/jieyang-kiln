/**
 * 离线裁剪衣服资产（issue #29）。
 *
 * 输入：kblood/CharacterCreator 仓库 output/clothing_*.glb（CC0-1.0，依据该仓库
 * LICENSE-NOTES.md：Garment GLB 全部为 CC0，GPL 只覆盖代码，不取代码）。
 * 输出：只含衣服网格 + 与人物同名 morph 的 GLB，贴图保留（本来只有几十 KB）。
 *
 * 为什么要裁：源文件的 92 条 morph 里，人物只用得上 18 条原生（滑杆覆盖的那批），
 * 其余七十多条（性别 / 年龄 / 体型宏、表情细节）游戏里永远不动，却占掉大半体积。
 * 裁完六件从 197–1006 KB 降到 98–458 KB。
 *
 * 用法：node tools/build-outfit.mjs <输入.glb> <输出.glb>
 */
import { NodeIO } from '@gltf-transform/core'
import { KHRMeshQuantization } from '@gltf-transform/extensions'
import { prune, dedup, sparse } from '@gltf-transform/functions'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('用法：node tools/build-outfit.mjs <输入.glb> <输出.glb>')
  process.exit(1)
}

const shape = JSON.parse(readFileSync(resolve(root, 'src/data/shape.json'), 'utf8'))
/** 人物网格上真实存在的原生 morph（gen_* 是运行时生成的，GLB 里没有） */
const KEEP = new Set(
  Object.values(shape.parts)
    .flatMap((part) => part.sliders)
    .flatMap((slider) => slider.channels)
    .map((channel) => channel.morph)
    .filter((name) => !name.startsWith('gen_')),
)

/** 某条 morph 里非零的顶点数：全零的 target 在衣服上没有意义（比如 blink 之于上衣）。 */
function nonZeroDeltas(target) {
  const array = target.getAttribute('POSITION').getArray()
  let count = 0
  for (let i = 0; i < array.length; i++) if (array[i] !== 0) count++
  return count
}

const io = new NodeIO().registerExtensions([KHRMeshQuantization])
const doc = await io.read(input)
const scene = doc.getRoot()

if (scene.listMeshes().length !== 1) {
  throw new Error(`衣服文件应该只有一个网格，实际 ${scene.listMeshes().length} 个`)
}

const dropped = []
for (const mesh of scene.listMeshes()) {
  const names = mesh.getExtras().targetNames ?? []
  for (const prim of mesh.listPrimitives()) {
    // 只留蒙皮 + UV 需要的语义：_CCZONE 是源工程的顶点分区标记，游戏里不用
    for (const semantic of prim.listSemantics()) {
      if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].includes(semantic)) {
        prim.setAttribute(semantic, null)
      }
    }
    const targets = prim.listTargets()
    if (targets.length !== names.length) {
      throw new Error(`morph 数量对不上：targets ${targets.length} / targetNames ${names.length}`)
    }
    const keepIdx = []
    for (let i = 0; i < names.length; i++) {
      if (!KEEP.has(names[i])) {
        dropped.push(`${names[i]}(不在人物上)`)
        continue
      }
      // 衣服上没有这条形变（blink 之于上衣、身高之于鞋）：留着只会让权重表对不齐
      if (nonZeroDeltas(targets[i]) === 0) {
        dropped.push(`${names[i]}(全零)`)
        continue
      }
      keepIdx.push(i)
    }
    const keepTargets = new Set(keepIdx.map((i) => targets[i]))
    for (const target of targets) {
      if (keepTargets.has(target)) {
        // 滑杆只改顶点位置：morph 法线贴图之外用不到，留着白占体积
        if (target.getAttribute('NORMAL')) target.setAttribute('NORMAL', null)
      } else {
        prim.removeTarget(target)
      }
    }
    mesh.setExtras({ ...mesh.getExtras(), targetNames: keepIdx.map((i) => names[i]) })
    // 默认权重数组跟着裁：three 按它建 morphTargetInfluences，长度对不上会丢掉整批 target
    const weights = mesh.getWeights()
    if (weights.length !== keepIdx.length) mesh.setWeights(keepIdx.map((i) => weights[i] ?? 0))
  }
  // 数量对不上就别写出去，免得运行时静默不跟随
  const kept = mesh.getExtras().targetNames ?? []
  if (kept.length === 0) throw new Error('一条 morph 都没留下，人物滑杆拉不动衣服')
}

await doc.transform(sparse({ ratio: 0 }), prune(), dedup())
const glb = await io.writeBinary(doc)

// 回读写出的字节自检：丢失发生在写稀疏 accessor 这一步，只查内存文档查不出来
const written = await io.readBinary(glb)
for (const mesh of written.getRoot().listMeshes()) {
  const names = mesh.getExtras().targetNames ?? []
  for (const prim of mesh.listPrimitives()) {
    prim.listTargets().forEach((target, i) => {
      if (nonZeroDeltas(target) === 0) throw new Error(`morph ${names[i]} 写入后全零`)
    })
  }
}

writeFileSync(output, glb)
console.log(`${input} → ${output}`)
console.log(`保留 morph ${written.getRoot().listMeshes()[0].listPrimitives()[0].listTargets().length} 条`)
console.log(`体积 ${(glb.byteLength / 1024).toFixed(0)} KB（原 ${(readFileSync(input).byteLength / 1024).toFixed(0)} KB）`)
console.log(`丢掉：${dropped.join(' ')}`)
