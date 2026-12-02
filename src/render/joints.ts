import * as THREE from 'three'

/**
 * 骨架跟随（M2，设计文档 §2.3）：morph 改形后骨骼位置要跟着重算，否则姿势
 * 绕着旧关节转——滑杆拉满（手臂变长 / 身体变高）时部位会错位。
 *
 * 做法：每根骨在静止位附近取一小圈顶点当锚点，用它们的 morph 位移估计关节位移。
 * 注意不能取「该骨皮肤权重的质心」——那落在整条肢体的中点，会把肩关节挪到手臂中间；
 * 锚点圈在关节上，身体变高时肩圈跟着上移、手臂变长时肩圈不动，正是关节该有的行为。
 * 拆泥夸张（gen_split_*）是共享顶点的 morph，同一套位移估计自然覆盖。
 */

/** 读取 morph delta 原始数组时的归一化系数（KHR_mesh_quantization 的 normalized 整数）。 */
function morphScaleOf(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number {
  if (!attr.normalized) return 1
  const array = attr.array
  if (array instanceof Int8Array) return 1 / 127
  if (array instanceof Uint8Array) return 1 / 255
  if (array instanceof Int16Array) return 1 / 32767
  if (array instanceof Uint16Array) return 1 / 65535
  return 1
}

/**
 * 顶点 v 在全部 morph 权重下的位置（模型空间；与 parts.ts 的 volumeOf 同一套读法）。
 * influenceAt 给每个顶点自己的权重来源——四个部位各有自己的 morph 权重数组，
 * 共享几何上同一顶点属于哪个部位就读哪块的（渲染也这么读）。
 */
export function morphedVertex(
  geo: THREE.BufferGeometry,
  v: number,
  out: THREE.Vector3,
  influenceAt: (morphIndex: number, vertex: number) => number,
): void {
  const pos = geo.attributes.position
  out.fromBufferAttribute(pos, v)
  const morphs = geo.morphAttributes.position ?? []
  const relative = geo.morphTargetsRelative
  for (let m = 0; m < morphs.length; m++) {
    const rawWeight = influenceAt(m, v)
    if (!rawWeight) continue
    const w = rawWeight * morphScaleOf(morphs[m])
    const arr = morphs[m].array
    if (relative) {
      out.x += arr[v * 3] * w
      out.y += arr[v * 3 + 1] * w
      out.z += arr[v * 3 + 2] * w
    } else {
      out.x += (arr[v * 3] - pos.getX(v)) * w
      out.y += (arr[v * 3 + 1] - pos.getY(v)) * w
      out.z += (arr[v * 3 + 2] - pos.getZ(v)) * w
    }
  }
}

/** 一根骨的锚点：静止位 + 附近的顶点圈。 */
export interface JointAnchor {
  readonly vertices: readonly number[]
  readonly rest: THREE.Vector3
}

/**
 * 每根骨找静止位附近的一圈顶点（离关节最近的，封顶 32 个）。
 * 半径内顶点不够 4 个就 ×1.6 外扩，直到够——手指这种小骨也不会空圈。
 */
export function jointAnchors(
  position: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number },
  joints: readonly { name: string; pos: THREE.Vector3 }[],
  radius = 0.06,
): Map<string, JointAnchor> {
  const out = new Map<string, JointAnchor>()
  const p = new THREE.Vector3()
  for (const joint of joints) {
    let r = radius
    for (;;) {
      const near: number[] = []
      for (let v = 0; v < position.count; v++) {
        p.set(position.getX(v), position.getY(v), position.getZ(v))
        if (p.distanceToSquared(joint.pos) <= r * r) near.push(v)
      }
      if (near.length >= 4 || r >= radius * 4) {
        // 近的在前（同一圈内离关节近的更有代表性）
        near.sort(
          (a, b) =>
            new THREE.Vector3(position.getX(a), position.getY(a), position.getZ(a)).distanceToSquared(joint.pos) -
            new THREE.Vector3(position.getX(b), position.getY(b), position.getZ(b)).distanceToSquared(joint.pos),
        )
        out.set(joint.name, { vertices: near.slice(0, 32), rest: joint.pos.clone() })
        break
      }
      r *= 1.6
    }
  }
  return out
}

/**
 * morph 后每根骨的新位置（模型空间）：静止位 + 锚点圈的平均位移。
 * 没有锚点（顶点全不在圈里）就留在静止位，不产生 NaN。
 */
export function morphedJointPositions(
  geo: THREE.BufferGeometry,
  anchors: ReadonlyMap<string, JointAnchor>,
  influenceAt: (morphIndex: number, vertex: number) => number,
): Map<string, THREE.Vector3> {
  const out = new Map<string, THREE.Vector3>()
  const p = new THREE.Vector3()
  for (const [name, anchor] of anchors) {
    let sx = 0
    let sy = 0
    let sz = 0
    let n = 0
    for (const v of anchor.vertices) {
      morphedVertex(geo, v, p, influenceAt)
      sx += p.x - anchor.rest.x
      sy += p.y - anchor.rest.y
      sz += p.z - anchor.rest.z
      n++
    }
    if (n === 0) {
      out.set(name, anchor.rest.clone())
      continue
    }
    out.set(name, new THREE.Vector3(anchor.rest.x + sx / n, anchor.rest.y + sy / n, anchor.rest.z + sz / n))
  }
  return out
}

/**
 * 指定局部旋转下每根骨的模型空间矩阵（不动骨骼树）。
 * bones 必须父在前；局部旋转与静止位叠加（q = rest × local）。
 */
export function boneWorldsAt(
  bones: readonly THREE.Bone[],
  restQuats: ReadonlyMap<string, THREE.Quaternion>,
  locals: ReadonlyMap<string, THREE.Quaternion>,
): Map<string, THREE.Matrix4> {
  const out = new Map<string, THREE.Matrix4>()
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  for (const bone of bones) {
    const local = locals.get(bone.name)
    if (local) q.copy(restQuats.get(bone.name) ?? local).multiply(local)
    else q.copy(restQuats.get(bone.name) ?? new THREE.Quaternion())
    m.compose(bone.position, q, bone.scale)
    const parent = bone.parent && (bone.parent as THREE.Bone).isBone ? out.get(bone.parent.name) : null
    if (parent) m.premultiply(parent)
    out.set(bone.name, m.clone())
  }
  return out
}

const _inverse = new THREE.Matrix4()

/**
 * 把模型空间的关节位写回骨骼树：自顶向下换算成局部 position，旋转保持不动。
 * bones 必须按「父在前」的顺序给（GLTFLoader 的骨骼列表就是），每写一根立刻
 * 刷新它的 world——子骨换算用的是父骨的新位。
 */
export function applyJointPositions(bones: readonly THREE.Bone[], positions: ReadonlyMap<string, THREE.Vector3>): void {
  for (const bone of bones) {
    const p = positions.get(bone.name)
    if (!p) continue
    if (bone.parent && (bone.parent as THREE.Bone).isBone) {
      bone.position.copy(p).applyMatrix4(_inverse.copy(bone.parent.matrixWorld).invert())
    } else {
      // 根骨：模型空间就是它的局部空间
      bone.position.copy(p)
    }
    bone.updateMatrixWorld(true)
  }
}
