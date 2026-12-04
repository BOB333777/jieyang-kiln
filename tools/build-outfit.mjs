/**
 * 离线裁剪衣服 / 发型资产（issue #29）。
 *
 * 输入：kblood/CharacterCreator 仓库 output/clothing_*.glb / hair_*.glb
 *       （CC0-1.0，依据该仓库 LICENSE-NOTES.md：output 下资产全 CC0，GPL 只覆盖代码）。
 * 输出：只含蒙皮几何 + 与人物同名 morph 的 GLB。
 *
 * 裁三样：
 * ① 材质与贴图——整尊泥胎阶段衣服和身体同色（设计文档 §2.6：颜色由上釉决定）。
 *    运行时由 createClayMaterial() 统一挂材质；TEXCOORD_0 保留，#31 上釉要靠它把釉刷到衣服上。
 * ② 源工程顶点语义 _CCZONE 之类。
 * ③ 用不上的 morph：源文件 92 条，人物滑杆只用得上少量原生；其余（性别 / 年龄 /
 *    表情）永远不动却占大半体积。全零 delta 也丢。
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
const rawArgs = process.argv.slice(2)
/**
 * 头发要保留 alpha 贴图。
 *
 * MakeHuman 的头发是一整片实心壳，靠贴图的 alpha 通道（`alphaMode: MASK`、cutoff 0.35）
 * 镂出发丝形状。把贴图裁掉以后，壳就变成一张盖住整张脸的面罩——#29 第三次评审
 * 「头发压在脖子上、像围了一圈领子」正是这个。所以头发留贴图，但只用它的 alpha：
 * 运行时把 alpha 转成灰度图挂 `alphaMap`，颜色仍由 `createClayMaterial()` 决定。
 */
const keepAlpha = rawArgs.includes('--keep-alpha')
const [input, output] = rawArgs.filter((arg) => !arg.startsWith('--'))
if (!input || !output) {
  console.error('用法：node tools/build-outfit.mjs <输入.glb> <输出.glb> [--keep-alpha]')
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
  throw new Error(`文件应该只有一个网格，实际 ${scene.listMeshes().length} 个`)
}

const dropped = []
for (const mesh of scene.listMeshes()) {
  const names = mesh.getExtras().targetNames ?? []
  for (const prim of mesh.listPrimitives()) {
    // 只留蒙皮 + UV 需要的语义：_CCZONE 是源工程的顶点分区标记，游戏里不用
    // TEXCOORD_0 必须留：#31 上釉靠它把釉刷到衣服 / 头发上
    for (const semantic of prim.listSemantics()) {
      if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].includes(semantic)) {
        prim.setAttribute(semantic, null)
      }
    }
    if (keepAlpha) {
      // 颜色不参与：贴图只提供 alpha，基色刷白，运行时颜色完全由泥胎材质决定
      const mat = prim.getMaterial()
      if (mat) {
        mat.setBaseColorFactor([1, 1, 1, 1])
        mat.setAlphaMode('MASK')
        mat.setAlphaCutoff(0.35)
      }
    } else {
      // 泥胎阶段不能自带颜色：斩断材质引用，prune() 会连带把贴图 / 图片一起删掉
      prim.setMaterial(null)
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
  // 发型可能一条原生 morph 都用不上（头发不随体重变宽），那也没关系：
  // 形变通道由运行时按人物名字补齐零 delta，几何本身跟头骨走就够了
}

for (const mat of [...scene.listMaterials()]) {
  if (!keepAlpha) mat.dispose()
}

await doc.transform(sparse({ ratio: 0 }), prune(), dedup())
const glb = await io.writeBinary(doc)

// 回读写出的字节自检：丢失发生在写稀疏 accessor 这一步，只查内存文档查不出来
const written = await io.readBinary(glb)
for (const mesh of written.getRoot().listMeshes()) {
  const names = mesh.getExtras().targetNames ?? []
  for (const prim of mesh.listPrimitives()) {
    if (!prim.getAttribute('TEXCOORD_0')) throw new Error('UV 丢了：#31 上釉会失效')
    if (!keepAlpha && prim.getMaterial()) throw new Error('材质没裁掉：泥胎阶段衣服不能自带颜色')
    if (keepAlpha && !prim.getMaterial()) throw new Error('头发的材质（alpha 裁剪）丢了，壳会变面罩')
    prim.listTargets().forEach((target, i) => {
      if (nonZeroDeltas(target) === 0) throw new Error(`morph ${names[i]} 写入后全零`)
    })
  }
}
const textures = written.getRoot().listTextures().length
if (keepAlpha && textures === 0) throw new Error('alpha 贴图没写进去：头发会变成实心面罩')
if (!keepAlpha && textures !== 0) throw new Error('贴图没裁干净')

writeFileSync(output, glb)
console.log(`${input} → ${output}`)
console.log(`保留 morph ${written.getRoot().listMeshes()[0].listPrimitives()[0].listTargets().length} 条`)
console.log(`体积 ${(glb.byteLength / 1024).toFixed(0)} KB（原 ${(readFileSync(input).byteLength / 1024).toFixed(0)} KB）`)
