import { useRef, useState } from 'react'
import { t } from '../content/text'
import { store, useSession } from '../game/session'
import { createOutfitRig, type OutfitRig } from '../render/outfitRig'
import { acquirePartRig } from '../render/partStore'
import { useStudio } from '../render/StudioScene'
import { OUTFITS, OUTFIT_NONE, wornOutfit } from '../sim/outfit'
import { poseOf } from '../sim/pose'
import { morphWeights } from '../sim/shape'
import { PARTS } from '../sim/split'

/**
 * ④ 衣服（设计文档 §2.4、issue #29）：在合体并摆好姿势的整身上选一件穿上。
 *
 * 衣服是社区现成的 CC0 模型（MakeHuman 骨架上的蒙皮网格），绑同一骨架、挂身体主网格下，
 * 所以「姿势跟随」「滑杆跟随」都是骨架自己算出来的，本阶段不搬动任何顶点。
 * 换穿 = 覆盖（一次一件，不叠穿）；点「不穿」脱掉。选择即落盘。
 */
export function OutfitStage({ onBack }: { onBack: () => void }) {
  const { session, canSave, discarded } = useSession()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  const readyRef = useRef(false)
  const outfitRef = useRef<OutfitRig | null>(null)

  useStudio((studio) => {
    // 部位网格全阶段共享（partStore）：衣服只借用，不拥有
    const parts = acquirePartRig(studio)
    let disposed = false

    setReady(false)
    setFailed(false)
    readyRef.current = false

    parts.ready
      .then(async () => {
        if (disposed) return
        const s = store.get().session
        parts.setSplit(s.s1_split)
        for (const part of PARTS) {
          parts.showPart(part)
          parts.setWeights(part, morphWeights(part, s.s2_shape[part]))
        }
        // 整身就位、姿势到终态之后才挂衣服：衣服的挂点是 body 主网格
        parts.enterFigure()
        // 先回静止位再合体：上一阶段留下的姿势与贴桌补偿要清掉。showFigure() 会把挂点摆回
        // 「站位 + 合体贴桌高度」，若此时 pose.seat 还停在上一阶段的姿势上，restorePose() 的
        // 增量会算成 0，人就被架在半空（或者陷进桌面）
        parts.restorePose(null)
        parts.showFigure()
        parts.restorePose(poseOf(s))

        const outfit = createOutfitRig({ parts })
        outfitRef.current = outfit
        await outfit.ready
        if (disposed) return
        outfit.show(wornOutfit(store.get().session))
        // 取景固定看整身：换件衣服镜头就推近拉远的话，六件没法对比；
        // 裤子和风衣的取景差一倍，换个顺序看就会晕
        const frame = parts.figureFrame()
        if (frame) studio.focusOn(frame.center, frame.radius, 0.2)
        readyRef.current = true
        setReady(true)
      })
      .catch((err) => {
        // 人物资产缺失时连整身都没有，衣服也无从谈起：说明情况，不白屏
        console.error('[outfit] 人物网格加载失败', err)
        if (!disposed) setFailed(true)
      })

    return () => {
      disposed = true
      studio.releaseFocus()
      // 衣服是本阶段自己建的：连网格一起释放
      outfitRef.current?.dispose()
      outfitRef.current = null
      // rig 是共享缓存：只把部位收起来，不 remove / dispose
      for (const part of PARTS) parts.hidePart(part)
      readyRef.current = false
    }
  })

  /** 换一件：先改数据（落盘），再换网格，最后按新衣服取景。 */
  function wear(id: number) {
    if (!readyRef.current) return
    store.setOutfit(id)
    const outfit = outfitRef.current
    if (!outfit) return
    outfit.show(id)
    outfit.syncWeights()
  }

  const worn = wornOutfit(session)

  return (
    <div className="stage">
      <div className="stage-head">
        <h1>{t('outfit.title')}</h1>
        <p className="hint">{failed ? t('outfit.failed') : t('outfit.hint')}</p>
        <div className="stage-actions">
          <button type="button" className="ghost" onClick={onBack}>
            {t('outfit.back')}
          </button>
        </div>
      </div>

      <div className="outfit-panel">
        <ul className="outfit-list">
          <li>
            <button
              type="button"
              className={worn === OUTFIT_NONE ? 'is-active is-bare' : 'is-bare'}
              onClick={() => wear(OUTFIT_NONE)}
              disabled={!ready || failed}
              aria-pressed={worn === OUTFIT_NONE}
            >
              {t('outfit.none')}
            </button>
          </li>
          {OUTFITS.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className={worn === o.id ? 'is-active' : undefined}
                onClick={() => wear(o.id)}
                disabled={!ready || failed}
                aria-pressed={worn === o.id}
              >
                {t(`outfit.${o.key}`)}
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
