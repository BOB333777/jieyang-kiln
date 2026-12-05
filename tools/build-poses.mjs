/**
 * 离线从 CC0 动画素材提取姿势预设（issue #28 素材导向改版）。
 *
 * 输入：Quaternius Universal Animation Library 的 AnimationLibrary.glb（CC0 1.0，
 * 下载自 EVEngine/EVEngine 仓库 examples/character-motion-lab/assets/quaternius/，
 * 原始出处 quaternius.itch.io/universal-animation-library）+ 仓库内
 * public/assets/body/clay-body.glb（人物骨架与静止位）。
 * 输出：src/data/pose.json 的 presets——每根骨相对游戏静止位的局部欧拉角（度，XYZ）。
 *
 * 原理：两套骨架的静止位不一样（游戏静止位上臂外张 41.8°、素材是 T/A 式），直接抄素材的
 * 局部旋转角会摆成别的姿势。所以按「世界空间 FK 重定向」：先正算素材骨架在选中
 * 帧的世界旋转，再按父先序把每根骨解回游戏骨架的局部空间（q = (父世界 × 静止位)⁻¹ × 素材世界），
 * 静止位的差异被吸收掉，剩下就是姿势本身的旋转。游戏运行时 q = q_rest × Euler 恰好是这个形式。
 *
 * 素材修正（每项都有对照验证，见 PR 验证节）：
 * - 跪 / 取物取动作帧：Fixing_Kneeling / PickUp_Table 是一次性动作片段，帧 0 还是站立起步，
 *   取动作保持段中帧（跪 t=2.5、取物 t=0.42）才有折叠腿 / 俯身伸手。
 * - 跳的手指取 Idle 自然蜷曲：Jump_Loop 全程手指伸直（屈曲 11-22°，对照 Idle 的 77°），
 *   静态截图观感像手指反张，改用 Idle 帧 0 的手指世界旋转（其余骨仍取 Jump 帧 0）。
 * - 站姿手臂贴身：素材 Idle 帧 0 上臂仍有 26-31° 外张（A 字），重定向后在游戏骨架
 *   世界空间把整条手臂子树（上臂→手指）绕水平轴压到 9° 贴身，肘/手随手臂刚性跟随。
 *
 * 用法：node tools/build-poses.mjs <素材.glb> [--dump]   默认写 src/data/pose.json；
 * --dump 只打印每预设的角度表到控制台，不写文件（人工核对用）。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [sourcePath, mode] = process.argv.slice(2)
if (!sourcePath) {
  console.error('用法：node tools/build-poses.mjs <素材.glb> [--dump]')
  process.exit(1)
}

/** 素材骨架（Quaternius UAL）→ 游戏骨架（Mixamo 命名）的解剖对应表。 */
const BONE_MAP = {
  root: 'Root',
  'DEF-hips': 'pelvis',
  'DEF-spine001': 'spine_01',
  'DEF-spine002': 'spine_02',
  'DEF-spine003': 'spine_03',
  'DEF-neck': 'neck_01',
  'DEF-head': 'head',
  'DEF-shoulderL': 'clavicle_l',
  'DEF-upper_armL': 'upperarm_l',
  'DEF-forearmL': 'lowerarm_l',
  'DEF-handL': 'hand_l',
  'DEF-f_index01L': 'index_01_l',
  'DEF-f_index02L': 'index_02_l',
  'DEF-f_index03L': 'index_03_l',
  'DEF-f_middle01L': 'middle_01_l',
  'DEF-f_middle02L': 'middle_02_l',
  'DEF-f_middle03L': 'middle_03_l',
  'DEF-f_pinky01L': 'pinky_01_l',
  'DEF-f_pinky02L': 'pinky_02_l',
  'DEF-f_pinky03L': 'pinky_03_l',
  'DEF-f_ring01L': 'ring_01_l',
  'DEF-f_ring02L': 'ring_02_l',
  'DEF-f_ring03L': 'ring_03_l',
  'DEF-thumb01L': 'thumb_01_l',
  'DEF-thumb02L': 'thumb_02_l',
  'DEF-thumb03L': 'thumb_03_l',
  'DEF-shoulderR': 'clavicle_r',
  'DEF-upper_armR': 'upperarm_r',
  'DEF-forearmR': 'lowerarm_r',
  'DEF-handR': 'hand_r',
  'DEF-f_index01R': 'index_01_r',
  'DEF-f_index02R': 'index_02_r',
  'DEF-f_index03R': 'index_03_r',
  'DEF-f_middle01R': 'middle_01_r',
  'DEF-f_middle02R': 'middle_02_r',
  'DEF-f_middle03R': 'middle_03_r',
  'DEF-f_pinky01R': 'pinky_01_r',
  'DEF-f_pinky02R': 'pinky_02_r',
  'DEF-f_pinky03R': 'pinky_03_r',
  'DEF-f_ring01R': 'ring_01_r',
  'DEF-f_ring02R': 'ring_02_r',
  'DEF-f_ring03R': 'ring_03_r',
  'DEF-thumb01R': 'thumb_01_r',
  'DEF-thumb02R': 'thumb_02_r',
  'DEF-thumb03R': 'thumb_03_r',
  'DEF-thighL': 'thigh_l',
  'DEF-shinL': 'calf_l',
  'DEF-footL': 'foot_l',
  'DEF-toeL': 'ball_l',
  'DEF-thighR': 'thigh_r',
  'DEF-shinR': 'calf_r',
  'DEF-footR': 'foot_r',
  'DEF-toeR': 'ball_r',
}

/**
 * 八个预设 ← 素材动画（循环片段取帧 0，一次性动作片段取动作保持段中帧）。
 * 名字沿用「存档里的 preset 不认识就回站」的语义：换掉的名字（lean / crossLeg）读档时丢字段不毁局。
 * armFlare：把重定向后的整条手臂（上臂→手指子树）在游戏世界空间压到该外张角（度）；
 * fingers：手指骨（五指 × 三段 × 双手）的世界旋转改从该片段取（素材跳姿手指伸直，观感反张）。
 */
const PRESETS = {
  stand: { clip: 'Idle_Loop', t: 0, armFlare: 9 },
  sit: { clip: 'Sitting_Idle_Loop', t: 0 },
  crouch: { clip: 'Crouch_Idle_Loop', t: 0 },
  kneel: { clip: 'Fixing_Kneeling', t: 2.5 },
  pickUp: { clip: 'PickUp_Table', t: 0.42 },
  raiseHand: { clip: 'Idle_Torch_Loop', t: 0 },
  dance: { clip: 'Dance_Loop', t: 0 },
  jump: { clip: 'Jump_Loop', t: 0, fingers: { clip: 'Idle_Loop', t: 0 } },
}

const DEG = 180 / Math.PI

async function loadGlb(path) {
  const file = readFileSync(path)
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  return new Promise((res, rej) => new GLTFLoader().parse(buffer, '', res, rej))
}

/** 骨架的父先序骨骼列表（root 在前）。 */
function parentFirst(gltf) {
  const out = []
  gltf.scene.traverse((o) => {
    if (o.isBone) out.push(o)
  })
  return out
}

/** 素材骨架在 t 时刻的世界旋转（FK：动画键局部四元数替换静止位，glTF 语义）。 */
function sourceWorlds(gltf, clip, t) {
  const worlds = new Map()
  const quat = new THREE.Quaternion()
  for (const bone of parentFirst(gltf)) {
    // 只取四元数轨道：同一骨还有 .position / .scale 轨道排在前面，find 前缀匹配会误取
    const track = clip.tracks.find((tr) => tr.name === `${bone.name}.quaternion`)
    if (track) {
      // three r169 的 KeyframeTrack 没有 getValue：用 createInterpolant（只收 resultBuffer）在精确键时刻采样
      const buffer = new Float32Array(4)
      const interpolant = track.createInterpolant(buffer)
      interpolant.evaluate(t)
      quat.set(buffer[0], buffer[1], buffer[2], buffer[3]).normalize()
    } else {
      // 没被动画动的骨留在静止位
      quat.copy(bone.quaternion)
    }
    const parent = bone.parent?.isBone ? worlds.get(bone.parent.name) : undefined
    if (parent) worlds.set(bone.name, new THREE.Quaternion().copy(parent).multiply(quat))
    else worlds.set(bone.name, quat.clone())
  }
  return worlds
}

/**
 * 把素材世界旋转重定向成游戏骨的局部欧拉角（度，XYZ，四舍五入到整数）。
 * 返回 Map<游戏骨名, [x,y,z]>；没对应素材骨的留在静止位（不进结果）。
 * 父先序 FK：解出来的角度（取整后）立刻写回世界旋转表，子骨解算用的是父骨「摆好之后」的世界。
 * deltas：每根骨的世界空间修正旋转（站姿压手臂用），目标 = Δ × 素材世界，整条子树刚性跟随。
 */
function retargetToGame(game, sourceWorlds, deltas) {
  const out = new Map()
  const worlds = new Map() // 游戏骨最终世界旋转（含姿势，父先序累积，取整后）
  const restWorld = new THREE.Quaternion()
  const target = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const srcQuat = new THREE.Quaternion()
  const local = new THREE.Quaternion()
  const parentWorld = new THREE.Quaternion()
  for (const bone of parentFirst(game)) {
    const srcName = Object.keys(BONE_MAP).find((k) => BONE_MAP[k] === bone.name)
    const src = srcName ? sourceWorlds.get(srcName) : undefined
    const parent = bone.parent?.isBone ? bone.parent : null
    if (parent && worlds.has(parent.name)) parentWorld.copy(worlds.get(parent.name))
    else parentWorld.identity()
    if (!src) {
      // 游戏多出来的骨：留静止位，世界旋转照算（子骨解算要用）
      worlds.set(bone.name, new THREE.Quaternion().copy(bone.quaternion).premultiply(parentWorld))
      continue
    }
    restWorld.copy(parentWorld).multiply(bone.quaternion)
    // q_euler = (父世界 × 游戏静止位)⁻¹ × (Δ × 素材世界)
    target.copy(restWorld).invert()
    const delta = deltas?.get(bone.name)
    if (delta) target.multiply(delta)
    target.multiply(srcQuat.copy(src))
    euler.setFromQuaternion(target, 'XYZ')
    const x = Math.round(euler.x * DEG)
    const y = Math.round(euler.y * DEG)
    const z = Math.round(euler.z * DEG)
    if (x !== 0 || y !== 0 || z !== 0) out.set(bone.name, [x, y, z])
    local.setFromEuler(euler)
    // 世界 = 父世界 × (静止位 × q_euler)，与 parts.ts 的应用形式一致（取整后的角度参与累积）
    worlds.set(bone.name, new THREE.Quaternion().copy(bone.quaternion).multiply(local).premultiply(parentWorld))
  }
  return out
}

const game = await loadGlb(resolve(root, 'public/assets/body/clay-body.glb'))
const ual = await loadGlb(sourcePath)
const clipOf = new Map(ual.animations.map((clip) => [clip.name, clip]))

/** 手指骨素材名（五指 × 三段 × 双手；拇指是 DEF-thumb，其余是 DEF-f_ 前缀）——「跳的手指取 Idle」按此替换世界旋转。 */
const FINGER_SRC_RE = /^DEF-(f_)?(index|middle|ring|pinky|thumb)\d\d[LR]$/

/** 主片段的世界旋转；fingers 覆盖时手指骨改从该片段取。 */
function mergedWorlds(animation, t, fingerOpt) {
  const worlds = sourceWorlds(ual, animation, t)
  if (!fingerOpt) return worlds
  const fingerClip = clipOf.get(fingerOpt.clip)
  if (!fingerClip) throw new Error(`素材里没有动画 ${fingerOpt.clip}（手指覆盖）`)
  const fingerWorlds = sourceWorlds(ual, fingerClip, fingerOpt.t)
  for (const srcName of Object.keys(BONE_MAP)) {
    if (!FINGER_SRC_RE.test(srcName)) continue
    const w = fingerWorlds.get(srcName)
    if (w) worlds.set(srcName, w)
  }
  return worlds
}

/**
 * 站姿手臂贴身：把重定向后的整条手臂子树（上臂 → 肘 → 手 → 手指）在游戏世界空间
 * 压到 armFlare 外张角。每根子树骨的目标世界 = R × 素材世界（同一个 R，刚性跟随）。
 */
function armFlareDeltas(worlds, armFlare) {
  const deltas = new Map()
  const down = new THREE.Vector3(0, -1, 0)
  const armDir = new THREE.Vector3()
  for (const [arm, child] of [['upperarm_l', 'lowerarm_l'], ['upperarm_r', 'lowerarm_r']]) {
    const srcName = Object.keys(BONE_MAP).find((k) => BONE_MAP[k] === arm)
    const src = worlds.get(srcName)
    if (!src) continue
    const childBone = game.scene.getObjectByName(child)
    if (!childBone) continue
    // 手臂长轴 = 子骨静止位方向（两套骨架的手臂网格长轴都与骨链一致，PCA 对照 ≤8°）
    armDir.copy(childBone.position).normalize().applyQuaternion(src)
    const flare = armDir.angleTo(down)
    const axis = new THREE.Vector3().crossVectors(armDir, down).normalize()
    const phi = flare - THREE.MathUtils.degToRad(armFlare)
    const R = new THREE.Quaternion().setFromAxisAngle(axis, phi)
    // 符号校验：选更贴身的那一侧（axis 取向取决于手臂方位，两种都试）
    const R2 = new THREE.Quaternion().setFromAxisAngle(axis, -phi)
    const f1 = armDir.clone().applyQuaternion(R).angleTo(down)
    const f2 = armDir.clone().applyQuaternion(R2).angleTo(down)
    const useR = f1 <= f2 ? R : R2
    const armRoot = game.scene.getObjectByName(arm)
    armRoot.traverse((o) => { if (o.isBone) deltas.set(o.name, useR.clone()) })
  }
  return deltas
}

const presets = {}
for (const [presetName, opt] of Object.entries(PRESETS)) {
  const { clip, t } = opt
  const animation = clipOf.get(clip)
  if (!animation) throw new Error(`素材里没有动画 ${clip}（预设 ${presetName}）`)
  const worlds = mergedWorlds(animation, t, opt.fingers)
  const deltas = opt.armFlare !== undefined ? armFlareDeltas(worlds, opt.armFlare) : undefined
  const bones = retargetToGame(game, worlds, deltas)
  presets[presetName] = { bones: Object.fromEntries(bones) }
  if (mode === '--dump') {
    console.log(`\n=== ${presetName} (${clip} @ t=${t}${opt.armFlare !== undefined ? `, armFlare=${opt.armFlare}` : ''}${opt.fingers ? `, fingers=${opt.fingers.clip}@${opt.fingers.t}` : ''}) ===`)
    for (const [bone, [x, y, z]] of bones) console.log(`  ${bone}: [${x}, ${y}, ${z}]`)
  }
}

if (mode === '--dump') process.exit(0)

const doc = {
  version: 2,
  comment:
    '③ 姿势（#28 素材导向改版）：八个预设，角度不再手工解剖估算，改为从 Quaternius Universal Animation Library ' +
    '（CC0 1.0，quaternius.itch.io/universal-animation-library；取用的 AnimationLibrary.glb 经 ' +
    'EVEngine/EVEngine@dev/examples/character-motion-lab/assets/quaternius 镜像下载）按「世界空间 FK 重定向」提取：' +
    '素材骨架与游戏骨架静止位不同（素材 T/A 式、游戏静止位上臂外张 41.8°），正算素材选中帧的世界旋转后按父先序解回游戏骨局部空间，' +
    'q = (父世界 × 游戏静止位)⁻¹ × 素材世界；运行时的应用形式正是 q = q_rest × Euler。' +
    'bones 是每根骨的局部欧拉角（度，XYZ 顺序），没列出的骨 = 静止位（切换时补帧回中立）。' +
    'transitionMs 是切换补帧时长（设计文档 §2.3：1 秒）。提取工具 tools/build-poses.mjs。' +
    '素材修正：循环片段取帧 0；一次性动作片段取动作保持段中帧（跪 Fixing_Kneeling t=2.5、取物 PickUp_Table t=0.42）；' +
    '跳的手指取 Idle 帧 0 自然蜷曲（Jump_Loop 全程手指伸直观感反张）；站姿在素材 Idle 帧 0 基础上把整条手臂子树压到 9° 贴身。' +
    '旧名 lean / crossLeg 被蹲 / 取物等取代：存档里的 preset 不认识时读档只丢姿势字段、整局不毁（pose.ts）。',
  transitionMs: 1000,
  presets,
}
writeFileSync(resolve(root, 'src/data/pose.json'), JSON.stringify(doc, null, 2) + '\n')
console.log('wrote src/data/pose.json')
