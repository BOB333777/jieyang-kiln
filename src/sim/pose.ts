import data from '../data/pose.json'
import type { GameSession } from '../game/types'

/**
 * 姿势规则（设计文档 §2.3）：五个预设，切换有 1 秒补帧，部位跟着骨骼走。
 * 姿势只改骨骼旋转，不改 morph；数据表 src/data/pose.json 是骨骼角度的唯一来源，
 * 每根骨是局部欧拉角（度，XYZ 顺序），相对 GLB 静止位叠加（q = q_rest × Euler）。
 */

export const POSE_NAMES = Object.keys(data.presets) as PoseName[]

export type PoseName = keyof typeof data.presets

/** 一根骨的局部欧拉角（度，XYZ 顺序）。 */
export type BoneEuler = readonly [number, number, number]

/** 某个预设的骨骼角度表：没列出的骨 = 静止位。 */
export function presetBones(name: PoseName): Readonly<Record<string, BoneEuler>> {
  // JSON 导入把数组推成 number[]（8 预设全非空后与 BoneEuler 三元组不重叠），经 unknown 收窄
  return data.presets[name].bones as unknown as Readonly<Record<string, BoneEuler>>
}

/** 切换补帧时长（毫秒，数据表）。 */
export const TRANSITION_MS: number = data.transitionMs

/** 存档里的 preset 是否合法；不合法按没选过处理（读档只丢姿势，不毁整局）。 */
export function isValidPoseName(raw: unknown): raw is PoseName {
  return typeof raw === 'string' && (POSE_NAMES as string[]).includes(raw)
}

/** 这一局的姿势：没选过 / 存档里不认识 → 'stand'（静止位）。 */
export function poseOf(session: GameSession): PoseName {
  const preset = session.s3_pose?.preset
  return isValidPoseName(preset) ? preset : 'stand'
}

/**
 * 选姿势，返回新一局（不改入参）。
 * 已选同一个预设时不产生新对象（幂等）；不合法名字夹回 'stand'。
 */
export function setPose(session: GameSession, name: PoseName): GameSession {
  const next = isValidPoseName(name) ? name : 'stand'
  if (poseOf(session) === next) return session
  return { ...session, s3_pose: { preset: next } }
}
