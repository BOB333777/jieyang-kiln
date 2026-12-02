import { describe, expect, it } from 'vitest'
import { exaggerationFactors, figureScale } from './assemble'

/**
 * 合体规则的行为测试：夸张系数由「泥量占比 ÷ 自然体积占比」决定，
 * 头分得多头就大；退化输入不产生 NaN，整身缩放随泥量单调。
 */

/** 一具自然体积占比为 头 1 : 身 5 : 臂 2 : 腿 3 的人（总体积 11）。 */
const NATURAL = { head: 1, body: 5, arms: 2, legs: 3 }
const DEFAULT_SPLIT = { head: 0.2, body: 0.4, arms: 0.15, legs: 0.25 }

describe('合体：部位夸张系数', () => {
  it('泥正好按自然体积分时，四个部位都不夸张', () => {
    const split = { head: 1 / 11, body: 5 / 11, arms: 2 / 11, legs: 3 / 11 }
    const e = exaggerationFactors(split, NATURAL)
    expect(e.head).toBeCloseTo(1, 9)
    expect(e.body).toBeCloseTo(1, 9)
    expect(e.arms).toBeCloseTo(1, 9)
    expect(e.legs).toBeCloseTo(1, 9)
  })

  it('默认比例下头分得比自然体积多：头放大、身缩小', () => {
    const e = exaggerationFactors(DEFAULT_SPLIT, NATURAL)
    expect(e.head).toBeGreaterThan(1)
    expect(e.body).toBeLessThan(1)
    // 头比身大出「分给头的泥 ÷ 自然头身比」的立方根倍
    expect(e.head / e.body).toBeCloseTo(Math.cbrt((0.2 / 0.4) * (5 / 1)), 9)
  })

  it('头拿走大半泥时，头是四个部位里最大的', () => {
    const e = exaggerationFactors({ head: 0.7, body: 0.1, arms: 0.1, legs: 0.1 }, NATURAL)
    expect(e.head).toBeGreaterThan(e.body)
    expect(e.head).toBeGreaterThan(e.arms)
    expect(e.head).toBeGreaterThan(e.legs)
  })

  it('某部位体积为 0 / 泥量为 0：退回不夸张，不给 NaN', () => {
    const e = exaggerationFactors({ ...DEFAULT_SPLIT, head: 0 }, { ...NATURAL, head: 0, legs: 0 })
    expect(Number.isFinite(e.head)).toBe(true)
    expect(e.head).toBe(1)
    expect(Number.isFinite(e.legs)).toBe(true)
  })

  it('全部体积退化：全部部位退回 1', () => {
    const e = exaggerationFactors(DEFAULT_SPLIT, { head: 0, body: 0, arms: 0, legs: 0 })
    expect(e).toEqual({ head: 1, body: 1, arms: 1, legs: 1 })
  })

  it('夸张系数随该部位的泥量单调上升', () => {
    const low = exaggerationFactors({ head: 0.1, body: 0.5, arms: 0.2, legs: 0.2 }, NATURAL)
    const high = exaggerationFactors({ head: 0.5, body: 0.3, arms: 0.1, legs: 0.1 }, NATURAL)
    expect(high.head).toBeGreaterThan(low.head)
    expect(high.body).toBeLessThan(low.body)
  })
})

describe('合体：整身统一缩放', () => {
  it('整身显示的总体积等于整团泥的体积', () => {
    // 总体积 2 的整身、泥量 16：S³ × 2 = 16 → S = 2
    const s = figureScale(16, 2, 1)
    expect(s ** 3 * 2).toBeCloseTo(16, 9)
  })

  it('gain 是口径系数：直接乘在立方根上', () => {
    expect(figureScale(8, 1, 0.5)).toBeCloseTo(1, 9)
  })

  it('泥量越多整身越大（单调）', () => {
    expect(figureScale(2, 1, 1)).toBeGreaterThan(figureScale(1, 1, 1))
  })

  it('泥量 / 体积退化：返回 0，不产生 NaN', () => {
    expect(figureScale(0, 1, 1)).toBe(0)
    expect(figureScale(1, 0, 1)).toBe(0)
  })
})
