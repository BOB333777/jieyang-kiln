import { useRef, useState } from 'react'
import { t } from '../content/text'
import { store, useSession } from '../game/session'
import { ASSEMBLE_SECONDS } from '../render/parts'
import { acquirePartRig } from '../render/partStore'
import { useStudio } from '../render/StudioScene'
import { poseOf } from '../sim/pose'
import { morphWeights } from '../sim/shape'
import { PARTS } from '../sim/split'

type Phase = 'assembling' | 'done'

/**
 * 合体（#27）：四个工位上的部位飞到整身位，拼回一尊完整的人物。
 *
 * 数据真相还是 s2_shape + s1_split——整身只是它们的另一种显示：拆泥比例走
 * gen_split_* 夸张 morph（缝口连续），滑杆形变原样保留。进场播一次合体补帧，
 * 播完可以「再看一遍」；之后按存档里的姿势摆好（#28），后续阶段都在这一尊上做。
 */
export function CombineStage({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { canSave, discarded } = useSession()
  const [phase, setPhase] = useState<Phase>('assembling')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  const phaseRef = useRef<Phase>(phase)
  const progressRef = useRef(0)
  const runningRef = useRef(false)
  const readyRef = useRef(false)
  phaseRef.current = phase

  useStudio((studio) => {
    // 部位网格全阶段共享（partStore）：合体不拥有它，只借用
    const parts = acquirePartRig(studio)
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
        // 抓工位当补帧起点，第一帧就是四个工位的样子
        parts.enterFigure()
        parts.assemble(0)
        // 镜头回到总览：四块从工位飞来，最后落成一尊
        studio.releaseFocus()
        readyRef.current = true
        setReady(true)
        progressRef.current = 0
        runningRef.current = true
        phaseRef.current = 'assembling'
        setPhase('assembling')
      })
      .catch((err) => {
        // 资产缺失 / 解析失败：留在场景里并说明，按钮不可用，不白屏
        console.error('[combine] 人物网格加载失败', err)
        if (!disposed) setFailed(true)
      })

    studio.frame = (dt) => {
      if (disposed || !readyRef.current || !runningRef.current) return
      progressRef.current = Math.min(1, progressRef.current + dt / ASSEMBLE_SECONDS)
      parts.assemble(progressRef.current)
      if (progressRef.current >= 1) {
        runningRef.current = false
        phaseRef.current = 'done'
        setPhase('done')
        // 拼好了：按存档里的姿势摆好（没有就是站姿），镜头凑近看整身
        parts.restorePose(poseOf(store.get().session))
        const frame = parts.figureFrame()
        if (frame) studio.focusOn(frame.center, frame.radius, 0.2)
      }
    }

    return () => {
      disposed = true
      studio.frame = null
      studio.releaseFocus()
      // rig 是共享缓存：只把部位收起来，不 remove / dispose，留给 StudioScene 统一释放
      for (const part of PARTS) parts.hidePart(part)
      readyRef.current = false
      runningRef.current = false
    }
  })

  function replay() {
    if (!readyRef.current || phaseRef.current !== 'done') return
    progressRef.current = 0
    runningRef.current = true
    phaseRef.current = 'assembling'
    setPhase('assembling')
  }

  return (
    <div className="stage">
      <div className="stage-head">
        <h1>{t('combine.title')}</h1>
        <p className="hint">{phase === 'done' ? t('combine.hint.done') : t('combine.hint')}</p>
        <div className="stage-actions">
          <button type="button" className="ghost" onClick={onBack}>
            {t('combine.back')}
          </button>
          <button type="button" onClick={onNext} disabled={!ready || failed || phase !== 'done'}>
            {t('combine.next')}
          </button>
        </div>
      </div>

      <div className="combine-panel">
        <p className="combine-status" aria-live="polite">
          {failed ? t('combine.failed') : phase === 'assembling' ? t('combine.assembling') : t('combine.done.hint')}
        </p>
        <div className="actions">
          <button type="button" className="ghost" onClick={replay} disabled={!ready || failed || phase !== 'done'}>
            {t('combine.replay')}
          </button>
        </div>
        {(!canSave || discarded) && (
          <p className="save-note">{!canSave ? t('split.memoryOnly') : t('split.discarded')}</p>
        )}
      </div>
    </div>
  )
}
