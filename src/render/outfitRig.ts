import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assetId, type AssetId } from '../assets/manifest'
import type { PartRig } from './parts'
import { createClayMaterial } from './clay'
import { OUTFIT_PIECES, visiblePieces, type OutfitSlots } from '../sim/outfit'

/**
 * ④ 衣服 / 发型（设计文档 §2.4、issue #29）：社区现成的 CC0 蒙皮网格，套在合体后的整身上。
 *
 * 按槽位组件化：hair / top / bottom / shoes / outerwear 各选一件，一起显示。
 * 资产本身是 MakeHuman 骨架上的蒙皮网格，骨骼与人物逐一同名（53 根）、顶点在同一模型空间，
 * 所以直接 bind 同一 Skeleton（恒等 bindMatrix + DetachedBindMode），姿势与滑杆自然跟随。
 *
 * 三件必须自己做的事：
 * ① 挂点。挂成 body 主网格的子对象：body 的 matrixWorld 已含整身位置、统一缩放与体积补偿，
 *    衣服吃同一份才不会跟身体错位。
 * ② 形变通道。人物滑杆大量走运行时生成的 gen_*（躯干伸缩、手臂加长……），现成 GLB 里没有。
 *    对几何跑同一套生成器（parts.generatedMorphsFor），按人物名字顺序补齐整张表，缺的补零占位。
 * ③ 材质。整尊泥胎阶段衣服和身体同色——丢掉 GLB 自带材质与贴图，统一挂 createClayMaterial()。
 *    颜色只由 #31 上釉决定；TEXCOORD_0 必须保留，上釉靠它把釉刷到衣服 / 头发上。
 */
export interface OutfitRig {
  /** 全部分件加载完（个别失败不影响整体，失败件显示时跳过） */
  readonly ready: Promise<void>
  /** 按槽位显示一整套；传 undefined = 用数据表 defaults（全身穿齐） */
  show(slots: OutfitSlots | undefined): void
  /** 把人物当前的 morph 权重同步到已穿的分件 */
  syncWeights(): void
  /** 与身体同一份泥胎材质（供行为测试与后续上釉阶段取用） */
  readonly clayMaterial: THREE.Material
  dispose(): void
}

/** 恒等 bindMatrix：与 parts.ts 的部位网格同一套解算（骨架在孤儿树上，世界变换恒等） */
const IDENTITY_BIND = new THREE.Matrix4()

interface Piece {
  readonly key: string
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

  // 一件材质给所有分件共用：贴图 / 噪声 / 粗糙度全来自 createClayMaterial()，
  // 只把明度压暗一点——同样是泥胎色，但衣服与皮肤的轮廓、衣褶能分辨出来。
  // 颜色仍不归衣阶段管：#31 上釉时整尊（含衣服）都由玩家刷釉改色。
  const clayMaterial = createClayMaterial() as THREE.MeshStandardMaterial
  clayMaterial.color.multiplyScalar(0.7)
  // 风衣 / 裙子的开口衣摆要看得见里子，单面会露出空洞
  clayMaterial.side = THREE.DoubleSide
  const pieces = new Map<string, Piece>()
  const failed = new Set<string>()
  let disposed = false
  let current: OutfitSlots | undefined

  async function build(key: string, asset: AssetId): Promise<THREE.SkinnedMesh | null> {
    const gltf = await new GLTFLoader().loadAsync(assetId(asset).url)
    let source: THREE.SkinnedMesh | null = null
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.SkinnedMesh
      if (!source && mesh.isSkinnedMesh) source = mesh
    })
    if (!source) throw new Error(`衣服文件里没有蒙皮网格：${key}`)
    const mesh: THREE.SkinnedMesh = source

    const geo = mesh.geometry
    // 衣服自带的原生 morph（weight / muscle / 脸那几条）：名字 → 原本的下标
    const own = mesh.morphTargetDictionary ?? {}
    const ownTargets = geo.morphAttributes.position ?? []
    // gen_* 不在 GLB 里：对衣服几何跑一遍人物那套生成器。必须在改 morphAttributes 之前算，
    // 生成器读的是顶点位置与骨骼权重
    const generated = new Map(parts.generatedMorphsFor(geo).map((m) => [m.name, m.delta]))

    // 上游衣物是贴着身体表面生成的：鞋壳和脚面、T 恤和胸腹几乎重合，深度测试会让身体赢，
    // 表现是「穿了鞋却还是光脚」「衣服像裸身」。沿法线外扩 4 mm，让分件明确在身体外面；
    // 只是挪动现成网格的表面，不重新造面。morph delta 是相对位移，不用跟着改。
    const position = geo.attributes.position as THREE.BufferAttribute
    const normal = geo.attributes.normal as THREE.BufferAttribute
    if (normal) {
      for (let i = 0; i < position.count; i++) {
        position.setXYZ(
          i,
          position.getX(i) + normal.getX(i) * 0.004,
          position.getY(i) + normal.getY(i) * 0.004,
          position.getZ(i) + normal.getZ(i) * 0.004,
        )
      }
      position.needsUpdate = true
      geo.computeBoundingSphere()
    }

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

    // 泥胎阶段：丢掉 GLB 自带材质与贴图，和身体同色同质感。
    // 保留 geo.attributes.uv（TEXCOORD_0）——#31 上釉靠它把釉刷到衣服上。
    mesh.material = clayMaterial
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
    const wanted = new Set(visiblePieces(current).map((p) => p.key))
    for (const piece of pieces.values()) piece.mesh.visible = wanted.has(piece.key)
  }

  const ready = Promise.all(
    OUTFIT_PIECES.map(async (def) => {
      try {
        const mesh = await build(def.key, def.asset)
        if (!mesh || disposed) return
        const piece: Piece = { key: def.key, mesh, dict: mesh.morphTargetDictionary ?? {} }
        pieces.set(def.key, piece)
        syncOne(piece)
        applyVisibility()
      } catch (err) {
        // 单件坏掉不该让整个阶段打不开：记下来，选到那件时就是没有
        failed.add(def.key)
        console.error(`[outfit] ${def.key} 加载失败`, err)
      }
    }),
  ).then(() => undefined)

  return {
    ready,
    clayMaterial,
    show(slots) {
      current = slots
      applyVisibility()
      for (const piece of visiblePieces(slots)) {
        const loaded = pieces.get(piece.key)
        if (loaded) syncOne(loaded)
      }
    },
    syncWeights() {
      for (const piece of pieces.values()) syncOne(piece)
    },
    dispose() {
      disposed = true
      for (const piece of pieces.values()) {
        piece.mesh.removeFromParent()
        piece.mesh.geometry.dispose()
      }
      pieces.clear()
      failed.clear()
      // 材质是共用的，只 dispose 一次；身体那份是另一实例，不受影响
      clayMaterial.dispose()
    },
  }
}
