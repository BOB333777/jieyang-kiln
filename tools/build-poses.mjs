/**
 * 离线从 CC0 动画素材提取姿势预设（issue #28 素材导向改版）。
 *
 * 输入：Quaternius Universal Animation Library 的 AnimationLibrary.glb（CC0 1.0，
 * 下载自 EVEngine/EVEngine 仓库 examples/character-motion-lab/assets/quaternius/，
 * 原始出处 quaternius.itch.io/universal-animation-library）+ 仓库内
 * public/assets/body/clay-body.glb（人物骨架与静止位）。
 * 输出：src/data/pose.json 的 presets——每根骨相对游戏静止位的局部欧拉角（度，XYZ）。
 *
 * 原理：两套骨架的静止位不一样（游戏是自然站立、素材是 T/A 式），直接抄素材的
 * 局部旋转角会摆成别的姿势。所以按「世界空间 FK 重定向」：先正算素材骨架在选中
 * 帧的世界旋转，再按父先序把每根骨解回游戏骨架的局部空间（q = (父世界 × 静止位)⁻¹ × 素材世界），
 * 静止位的差异被吸收掉，剩下就是姿势本身的旋转。游戏运行时 q = q_rest × Euler 恰好是这个形式。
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
 * 八个预设 ← 素材动画（帧 0 是循环片段的代表性帧；动作是原地循环，帧 0 姿态完整）。
 * 名字沿用「存档里的 preset 不认识就回站」的语义：换掉的名字（lean / crossLeg）读档时丢字段不毁局。
 */
const PRESETS = {
  stand: { clip: 'Idle_Loop', t: 0 },
  sit: { clip: 'Sitting_Idle_Loop', t: 0 },
  crouch: { clip: 'Crouch_Idle_Loop', t: 0 },
  kneel: { clip: 'Fixing_Kneeling', t: 0 },
  pickUp: { clip: 'PickUp_Table', t: 0 },
  raiseHand: { clip: 'Idle_Torch_Loop', t: 0 },
  dance: { clip: 'Dance_Loop', t: 0 },
  jump: { clip: 'Jump_Loop', t: 0 },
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
 */
function retargetToGame(game, sourceWorlds) {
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
    // q_euler = (父世界 × 游戏静止位)⁻¹ × 素材世界
    target.copy(restWorld).invert().multiply(srcQuat.copy(src))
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

const presets = {}
for (const [presetName, { clip, t }] of Object.entries(PRESETS)) {
  const animation = clipOf.get(clip)
  if (!animation) throw new Error(`素材里没有动画 ${clip}（预设 ${presetName}）`)
  const worlds = sourceWorlds(ual, animation, t)
  const bones = retargetToGame(game, worlds)
  if (presetName === 'stand') {
    // 站姿 = 静止位：素材 Idle 帧 0 与静止位几乎重合，角度过小会让「贴桌」算出噪声；
    // 直接写空表，语义 = 静止位（与存档兜底一致）
    presets[presetName] = { bones: {} }
  } else {
    presets[presetName] = { bones: Object.fromEntries(bones) }
  }
  if (mode === '--dump') {
    console.log(`\n=== ${presetName} (${clip} @ t=${t}) ===`)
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
    '素材骨架与游戏骨架静止位不同（素材 T/A 式、游戏自然站立），正算素材选中帧的世界旋转后按父先序解回游戏骨局部空间，' +
    'q = (父世界 × 游戏静止位)⁻¹ × 素材世界；运行时的应用形式正是 q = q_rest × Euler。' +
    'bones 是每根骨的局部欧拉角（度，XYZ 顺序），没列出的骨 = 静止位（切换时补帧回中立）。' +
    'transitionMs 是切换补帧时长（设计文档 §2.3：1 秒）。提取工具 tools/build-poses.mjs，素材帧取循环片段帧 0。' +
    '旧名 lean / crossLeg 被蹲 / 取物等取代：存档里的 preset 不认识时读档只丢姿势字段、整局不毁（pose.ts）。',
  transitionMs: 1000,
  presets,
}
writeFileSync(resolve(root, 'src/data/pose.json'), JSON.stringify(doc, null, 2) + '\n')
console.log('wrote src/data/pose.json')
