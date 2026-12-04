import { describe, expect, it } from 'vitest'
import { newSession } from '../game/types'
import { defaultSplit } from './split'
import { POSE_NAMES, isValidPoseName, poseOf, presetBones, setPose } from './pose'

/**
 * 姿势规则的行为测试：八个预设都可选、重复选幂等、非法名字夹回静止位；
 * 旧档没有 s3_pose 也按静止位读。
 */

const session = () => newSession('pose-test', defaultSplit())

describe('姿势：预设表', () => {
  it('八个预设都在数据表里', () => {
    expect(POSE_NAMES).toEqual(['stand', 'sit', 'crouch', 'kneel', 'pickUp', 'raiseHand', 'dance', 'jump'])
  })

  it('站姿是静止位：一根骨都不动', () => {
    expect(presetBones('stand')).toEqual({})
  })

  it('其余七个预设都有骨骼角度', () => {
    for (const name of ['sit', 'crouch', 'kneel', 'pickUp', 'raiseHand', 'dance', 'jump'] as const) {
      expect(Object.keys(presetBones(name)).length).toBeGreaterThan(0)
    }
  })
})

describe('姿势：会话状态', () => {
  it('没选过姿势：读出来是站（静止位）', () => {
    expect(poseOf(session())).toBe('stand')
  })

  it('选姿势后读出来就是它', () => {
    const s = setPose(session(), 'sit')
    expect(poseOf(s)).toBe('sit')
    expect(s.s3_pose).toEqual({ preset: 'sit' })
  })

  it('选另一个姿势覆盖前一个', () => {
    const s = setPose(setPose(session(), 'kneel'), 'dance')
    expect(poseOf(s)).toBe('dance')
  })

  it('重复选同一预设：幂等，不产生新对象', () => {
    const a = session()
    const b = setPose(a, 'jump')
    expect(setPose(b, 'jump')).toBe(b)
  })

  it('选姿势不改其它字段', () => {
    const a = session()
    const b = setPose(a, 'sit')
    expect(b.s1_split).toEqual(a.s1_split)
    expect(b.s2_shape).toBe(a.s2_shape)
  })
})

describe('姿势：非法输入', () => {
  it('不认识的预设名不合法', () => {
    expect(isValidPoseName('flying')).toBe(false)
    expect(isValidPoseName('')).toBe(false)
    expect(isValidPoseName(3)).toBe(false)
  })

  it('存档里的 preset 不合法：读出来是站', () => {
    const s = { ...session(), s3_pose: { preset: 'flying' } as never }
    expect(poseOf(s)).toBe('stand')
  })

  it('八个预设名都合法', () => {
    for (const name of POSE_NAMES) expect(isValidPoseName(name)).toBe(true)
  })
})
