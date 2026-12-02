import type { Part, Split } from '../game/types'

/**
 * 合体规则（#27，设计文档「合体」小节）：四个部位拼回一尊整身时，拆泥比例
 * 表现为每个部位的夸张系数——泥给多少，部位相对它的自然体积就放大多少。
 *
 * 整身只有两级缩放：整身统一缩放 S（全部泥 = 一整团）和每部位的夸张系数 e_p。
 * 渲染层把夸张系数做成按骨骼权重衰减的 morph（枢轴在部位与躯干相接的关节），
 * 四个部位共享顶点，所以缝口必然连续（见 src/render/parts.ts 的 gen_split_*）。
 */

/** 部位体积（静置、中性形变）按部位给，单位任意（只取比例）。 */
export type PartVolumes = Record<Part, number>

/**
 * 每部位的夸张系数：e_p = ∛(share_p × V_total / V_p)。
 * share_p = V_p / V_total（泥正好按自然体积分）时 e_p = 1，不夸张；
 * 体积退化（≤ 0）或泥量非正时退回 1，不产生 NaN / 无穷。
 */
export function exaggerationFactors(split: Split, volumes: PartVolumes): PartVolumes {
  let total = 0
  for (const part of Object.keys(volumes) as Part[]) total += Math.max(volumes[part], 0)
  const out = {} as PartVolumes
  for (const part of Object.keys(split) as Part[]) {
    const v = Math.max(volumes[part], 0)
    const share = Math.max(split[part], 0)
    out[part] = v > 1e-12 && share > 1e-12 && total > 1e-12 ? Math.cbrt((share * total) / v) : 1
  }
  return out
}

/**
 * 整身统一缩放：S = gain × ∛(整团泥体积 ÷ 整身静置体积)。
 * 四块泥合起来就是那一整团泥：整身显示的总体积应当等于整团泥的体积。
 * 泥量或体积退化时返回 0，调用方按不显示处理。
 */
export function figureScale(totalClay: number, totalVolume: number, gain: number): number {
  if (totalClay <= 1e-12 || totalVolume <= 1e-12) return 0
  return gain * Math.cbrt(totalClay / totalVolume)
}
