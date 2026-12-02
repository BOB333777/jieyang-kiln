import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { applyJointPositions, jointAnchors, morphedJointPositions } from './joints'

/**
 * 骨架跟随的行为测试：关节位由静止位附近一圈顶点的 morph 位移估计——
 * 不是该骨皮肤权重的质心（那会落到肢体中点）。合成小几何，不碰真实资产。
 */

/** 一根竖直「肢体」：关节在 y=0.5，上下各有一圈顶点。 */
function makeLimb() {
  const positions: number[] = []
  // 关节圈：绕 (0, 0.5, 0) 一圈 8 个顶点
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    positions.push(Math.cos(a) * 0.02, 0.5 + Math.sin(a) * 0.02, 0)
  }
  // 远端圈：y=0 与 y=1 各一圈（离关节远，不该左右关节估计）
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    positions.push(Math.cos(a) * 0.02, 0 + Math.sin(a) * 0.02, 0)
    positions.push(Math.cos(a) * 0.02, 1 + Math.sin(a) * 0.02, 0)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  // 相对 morph：关节圈顶点 +0.1 x，远端圈 +0.5 x（如果质心法，位移会被远端圈拉偏）
  const delta = new Float32Array(positions.length)
  for (let v = 0; v < 24; v++) {
    const y = positions[v * 3 + 1]
    delta[v * 3] = y > 0.4 && y < 0.6 ? 0.1 : 0.5
  }
  geo.morphAttributes.position = [new THREE.BufferAttribute(delta, 3)]
  geo.morphTargetsRelative = true
  return geo
}

describe('骨架跟随：关节锚点', () => {
  it('每根骨的锚点圈非空，且近的在前', () => {
    const geo = makeLimb()
    const anchors = jointAnchors(geo.attributes.position, [{ name: 'knee', pos: new THREE.Vector3(0, 0.5, 0) }])
    const anchor = anchors.get('knee')
    expect(anchor).toBeDefined()
    expect(anchor!.vertices.length).toBeGreaterThanOrEqual(4)
    const pos = geo.attributes.position
    const d = (v: number) => new THREE.Vector3(pos.getX(v), pos.getY(v), pos.getZ(v)).distanceTo(anchor!.rest)
    expect(d(anchor!.vertices[0])).toBeLessThanOrEqual(d(anchor!.vertices[anchor!.vertices.length - 1]))
  })
})

describe('骨架跟随：关节位移估计', () => {
  it('关节位跟着附近顶点的位移走，远端顶点不掺和', () => {
    const geo = makeLimb()
    const anchors = jointAnchors(geo.attributes.position, [{ name: 'knee', pos: new THREE.Vector3(0, 0.5, 0) }])
    const influences = [1]
    const moved = morphedJointPositions(geo, anchors, (m) => influences[m])
    const knee = moved.get('knee')!
    // 锚点圈全是关节圈的顶点（离关节 0.02），远端圈 0.5 远不该进圈
    expect(knee.x).toBeCloseTo(0.1, 6)
    expect(knee.y).toBeCloseTo(0.5, 6)
  })

  it('morph 权重为 0：关节留在静止位', () => {
    const geo = makeLimb()
    const anchors = jointAnchors(geo.attributes.position, [{ name: 'knee', pos: new THREE.Vector3(0, 0.5, 0) }])
    const moved = morphedJointPositions(geo, anchors, () => 0)
    expect(moved.get('knee')!.x).toBeCloseTo(0, 6)
  })
})

describe('骨架跟随：写回骨骼树', () => {
  it('模型空间关节位 → 局部 position，父骨带旋转也对', () => {
    const parent = new THREE.Bone()
    parent.name = 'hip'
    parent.position.set(1, 0, 0)
    parent.rotation.z = Math.PI / 2 // 父骨转 90°，子骨局部坐标跟着转
    const child = new THREE.Bone()
    child.name = 'knee'
    parent.add(child)
    parent.updateMatrixWorld(true)
    child.updateMatrixWorld(true)

    applyJointPositions([parent, child], new Map([['knee', new THREE.Vector3(2, 1, 0)]]))
    // 父骨没在表里：留在原位；子骨的 world 原点 = 模型空间关节位
    expect(parent.position.x).toBe(1)
    child.updateMatrixWorld(true)
    const world = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld)
    expect(world.x).toBeCloseTo(2, 6)
    expect(world.y).toBeCloseTo(1, 6)
    expect(world.z).toBeCloseTo(0, 6)
  })

  it('表里没有的骨不动', () => {
    const bone = new THREE.Bone()
    bone.name = 'head'
    bone.position.set(3, 4, 5)
    bone.updateMatrixWorld(true)
    applyJointPositions([bone], new Map())
    expect(bone.position.x).toBe(3)
  })
})
