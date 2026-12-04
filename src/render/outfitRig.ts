import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assetId } from '../assets/manifest'
import type { PartRig } from './parts'
import { OUTFIT_NONE, OUTFITS, outfitById } from '../sim/outfit'

/**
 * ④ 衣服（设计文档 §2.4、issue #29）：社区现成的 CC0 衣服，套在合体后的整身上。
 *
 * 为什么不自己造衣面：这些 GLB 本来就是 MakeHuman 骨架上的蒙皮网格，骨骼与人物逐一同名、
 * 顶点在同一模型空间。挂到人物身上、绑同一个骨架，姿势与滑杆自然跟着走，不需要裁剪、
 * 不需要单独一套 UV，也不会出现「布边被身体断面啃掉」这种事。
 *
 * 两件必须自己做的事：
 * ① 挂点。衣服挂成 body 主网格的子对象：body 的 matrixWorld 里已经含了整身位置、
 *    统一缩放与「部位体积补偿」的缩放，衣服吃同一份，才不会跟身体错位。
 * ② 形变通道。人物滑杆大量走运行时生成的 gen_*（躯干轴向伸缩、手臂加长……），
 *    现成衣服的 GLB 里没有这批 delta。不补的话拉长手臂，袖子留在原地。这里对衣服
 *    几何跑同一套生成器（parts.generatedMorphsFor），按名字补齐人物的整张表。
 */
export interface OutfitRig {
  /** 全部衣服加载完（个别失败不影响整体，失败件在 show 时跳过） */
  readonly ready: Promise<void>
  /** 显示某件；0 = 全脱掉。未加载完的件会在加载完成后自动显示 */
  show(id: number): void
  /** 把人物当前的 morph 权重同步到衣服（换衣、进出阶段、改滑杆后调用） */
  syncWeights(): void
  dispose(): void
}

/** 恒等 bindMatrix：与 parts.ts 的部位网格同一套解算（骨架在孤儿树上，世界变换恒等） */
const IDENTITY_BIND = new THREE.Matrix4()

interface Piece {
  readonly id: number
  readonly mesh: THREE.SkinnedMesh
  /** 名字 → 在本件 geometry.morphAttributes.position 里的下标 */
  readonly dict: Record<string, number>
}

export function createOutfitRig({ parts }: { parts: PartRig }): OutfitRig {
  const anchor = parts.figureSkin()
  if (!anchor) throw new Error('衣服需要合体后的整身网格，此时还没加载完')
  const skin = anchor

  // 人物身上全部形变通道的顺序：衣服照这张表对齐，权重就能按名字一一对上
  const names = Object.keys(skin.mesh.morphTargetDictionary ?? {})
  if (names.length === 0) throw new Error('人物网格没有 morph 通道，衣服无法跟随形体')

  const pieces = new Map<number, Piece>()
  const failed = new Set<number>()
  let disposed = false
  let current = OUTFIT_NONE

  async function build(id: number): Promise<THREE.SkinnedMesh | null> {
    const def = outfitById(id)
    if (!def) return null

    const gltf = await new GLTFLoader().loadAsync(assetId(def.asset).url)
    let source: THREE.SkinnedMesh | null = null
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.SkinnedMesh
      if (!source && mesh.isSkinnedMesh) source = mesh
    })
    if (!source) throw new Error(`衣服文件里没有蒙皮网格：${def.key}`)
    const mesh: THREE.SkinnedMesh = source

    const geo = mesh.geometry
    // 衣服自带的原生 morph（weight / muscle / 脸那几条）：名字 → 原本的下标
    const own = mesh.morphTargetDictionary ?? {}
    const ownTargets = geo.morphAttributes.position ?? []
    // gen_* 不在 GLB 里：对衣服几何跑一遍人物那套生成器。必须在改 morphAttributes 之前算，
    // 生成器读的是顶点位置与骨骼权重
    const generated = new Map(parts.generatedMorphsFor(geo).map((m) => [m.name, m.delta]))
    const count = geo.attributes.position.count
    const targets: THREE.BufferAttribute[] = []
    const dict: Record<string, number> = {}
    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      dict[name] = i
      const ownIndex = own[name]
      if (ownIndex !== undefined && ownTargets[ownIndex]) {
        targets.push(ownTargets[ownIndex] as THREE.BufferAttribute)
        continue
      }
      const delta = generated.get(name)
      // 衣服上没有这条（脸部的、身高的）：给一条全零 delta 占位。
      // 不能省——省了下标就会错位，weights 按名字查到的通道全是别人的
      targets.push(new THREE.BufferAttribute(delta ?? new Float32Array(count * 3), 3))
    }
    geo.morphAttributes.position = targets
    // 与 parts.ts 一致：morph 法线留着只会和生成式 target 数量对不上
    delete geo.morphAttributes.normal
    geo.morphTargetsRelative = true

    mesh.morphTargetDictionary = dict
    mesh.morphTargetInfluences = new Array(names.length).fill(0)

    const material = mesh.material as THREE.MeshStandardMaterial
    if (material) {
      // 风衣、裙子这类开口衣摆要看得见里子，单面会露出空洞
      material.side = THREE.DoubleSide
      material.shadowSide = THREE.FrontSide
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
    // 骨架形变后包围球不准，被视锥裁掉就会整件消失
    mesh.frustumCulled = false

    // 从原场景里摘出来挂到身体主网格下：body 的 matrixWorld 就是「模型空间 → 世界」的那一份，
    // 衣服几何与 body 几何在同一空间，挂上去即对齐
    mesh.removeFromParent()
    mesh.position.set(0, 0, 0)
    mesh.quaternion.identity()
    mesh.scale.set(1, 1, 1)
    mesh.matrixAutoUpdate = false
    mesh.matrix.identity()
    mesh.bind(skin.skeleton, IDENTITY_BIND)
    mesh.bindMode = THREE.DetachedBindMode
    mesh.visible = false
    skin.mesh.add(mesh)
    return mesh
  }

  function syncOne(piece: Piece): void {
    const merged = parts.mergedMorphWeights()
    const influences = piece.mesh.morphTargetInfluences
    if (!influences) return
    for (const [name, index] of Object.entries(piece.dict)) influences[index] = merged[name] ?? 0
  }

  function applyVisibility(): void {
    for (const piece of pieces.values()) piece.mesh.visible = piece.id === current
  }

  const ready = Promise.all(
    OUTFITS.map(async (def) => {
      try {
        const mesh = await build(def.id)
        if (!mesh || disposed) return
        const piece: Piece = { id: def.id, mesh, dict: mesh.morphTargetDictionary ?? {} }
        pieces.set(def.id, piece)
        syncOne(piece)
        applyVisibility()
      } catch (err) {
        // 单件坏掉不该让整个阶段打不开：记下来，选中时跳过
        failed.add(def.id)
        console.error(`[outfit] ${def.key} 加载失败`, err)
      }
    }),
  ).then(() => undefined)

  return {
    ready,
    show(id) {
      current = id
      applyVisibility()
      const piece = pieces.get(id)
      if (piece) syncOne(piece)
    },
    syncWeights() {
      for (const piece of pieces.values()) syncOne(piece)
    },
    dispose() {
      disposed = true
      for (const piece of pieces.values()) {
        piece.mesh.removeFromParent()
        const material = piece.mesh.material as THREE.Material | THREE.Material[]
        if (Array.isArray(material)) for (const m of material) m.dispose()
        else material?.dispose()
        piece.mesh.geometry.dispose()
      }
      pieces.clear()
      failed.clear()
    },
  }
}
