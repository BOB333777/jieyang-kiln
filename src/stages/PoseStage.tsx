import { useRef, useState } from 'react'
import { t } from '../content/text'
import { store, useSession } from '../game/session'
import type { PartRig } from '../render/parts'
import { acquirePartRig } from '../render/partStore'
import { useStudio } from '../render/StudioScene'
import { POSE_NAMES, poseOf, type PoseName } from '../sim/pose'
import { morphWeights } from '../sim/shape'
import { PARTS } from '../sim/split'

/**
 * ③ 姿势：合体后的整身上选五个预设（站 / 坐 / 倚 / 跪 / 盘腿）。
 *
 * 点选后骨骼从当前旋转补帧到目标（1 秒），四个部位跟着骨骼走（蒙皮，部位跟随）；
 * 贴桌高度随姿势插值——坐 / 跪 / 盘腿的最低点是臀 / 膝 / 腿侧，不垫起来会陷进桌面。
 * 姿势是数据（s3_pose）：点击即落盘，补帧只是表现；换选随时可以，从当前姿态续接。
 */
export function PoseStage({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { session, canSave, discarded } = useSession()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [animating, setAnimating] = useState(false)

  const readyRef = useRef(false)
  const animatingRef = useRef(false)
  const rigRef = useRef<PartRig | null>(null)

  useStudio((studio) => {
    // 部位网格全阶段共享（partStore）：姿势不拥有它，只借用
    const parts = acquirePartRig(studio)
    rigRef.current = parts
    let disposed = false

    setReady(false)
    setFailed(false)
    readyRef.current = false

    parts.ready
      .then(() => {
        if (disposed) return
        const s = store.get().session
        parts.setSplit(s.s1_split)
        for (const part of PARTS) {
          parts.showPart(part)
          parts.setWeights(part, morphWeights(part, s.s2_shape[part]))
        }
        // 直接拼成整身（不从合体补帧重播），恢复存档里的姿势到终态
        parts.enterFigure()
        // 先回静止位再合体：上一阶段留下的姿势与贴桌补偿要清掉。showFigure() 会把挂点摆回
        // 「站位 + 合体贴桌高度」，若此时 pose.seat 还停在上一阶段的姿势上，restorePose() 的
        // 增量会算成 0，人就被架在半空（或者陷进桌面）
        parts.restorePose(null)
        parts.showFigure()
        parts.restorePose(poseOf(s))
        const frame = parts.figureFrame()
        if (frame) studio.focusOn(frame.center, frame.radius, 0.2)
        readyRef.current = true
        setReady(true)
      })
      .catch((err) => {
        // 资产缺失 / 解析失败：留在场景里并说明，按钮不可用，不白屏
        console.error('[pose] 人物网格加载失败', err)
        if (!disposed) setFailed(true)
      })

    studio.frame = (dt) => {
      if (disposed || !readyRef.current) return
      const running = parts.advancePose(dt)
      if (running !== animatingRef.current) {
        animatingRef.current = running
        setAnimating(running)
      }
    }

    return () => {
      disposed = true
      studio.frame = null
      studio.releaseFocus()
      // rig 是共享缓存：只把部位收起来，不 remove / dispose，留给 StudioScene 统一释放
      for (const part of PARTS) parts.hidePart(part)
      rigRef.current = null
      readyRef.current = false
      animatingRef.current = false
    }
  })

  function choose(name: PoseName) {
    if (!readyRef.current) return
    store.setPose(name)
    rigRef.current?.setPoseTarget(name)
  }

  const active = poseOf(session)

  return (
    <div className="stage">
      <div className="stage-head">
        <h1>{t('pose.title')}</h1>
        <p className="hint">{animating ? t('pose.switching') : t('pose.hint')}</p>
        <div className="stage-actions">
          <button type="button" className="ghost" onClick={onBack}>
            {t('pose.back')}
          </button>
          {/* 姿势在衣服之前：骨骼摆好了才穿得上（设计文档 §2.3） */}
          <button type="button" onClick={onNext} disabled={!ready || failed}>
            {t('pose.next')}
          </button>
        </div>
      </div>

      <div className="pose-panel">
        <p className="pose-status" aria-live="polite">
          {failed ? t('pose.failed') : ''}
        </p>
        <ul className="pose-presets">
          {POSE_NAMES.map((name) => (
            <li key={name}>
              <button
                type="button"
                className={name === active ? 'is-active' : undefined}
                onClick={() => choose(name)}
                disabled={!ready || failed}
                aria-pressed={name === active}
              >
                {t(`pose.preset.${name}`)}
              </button>
            </li>
          ))}
        </ul>
        {(!canSave || discarded) && (
          <p className="save-note">{!canSave ? t('split.memoryOnly') : t('split.discarded')}</p>
        )}
      </div>
    </div>
  )
}
