// 局面の振り返り：雀魂などのスクショを読み込んで、その局面の最善の切り方と理由を出す
// 画像は端末の中だけで処理する。牌の見分け方は、あなたが教えた見本から覚える。

import { useEffect, useMemo, useRef, useState } from 'react'
import { TileName, TileView } from '../components/Tile'
import { kindLabel, numOf, type Kind } from '../engine/tiles'
import { PATTERN_BY_ID } from '../quiz/patterns'
import type { DiscardQ, Meld } from '../quiz/types'
import { WIND_BA, WIND_CHA, WIND_JP, shantenText, type QTile } from '../quiz/util'
import { rd } from '../reading'
import { analyzePosition, tilesToString } from '../review/position'
import { playSound } from '../sound'
import { boxesOf, detectStrip, type Box, type Strip } from '../vision/image'
import { loadImageFile, type LoadedImage } from '../vision/load'
import {
  addTemplate,
  classify,
  emptyStore,
  featureForLearning,
  keyOf,
  knownKinds,
  loadStore,
  parseKey,
  prepare,
  saveStore,
  type Reading,
  type TemplateStore,
} from '../vision/templates'
import { PatternLesson } from './QuizScreen'
import { DiscardExplain } from './quiz/Explain'
import { HandRow, NamesContext, type HandMark } from './quiz/TileRow'

const ALL_KEYS: { kind: Kind; red: boolean }[] = [
  ...Array.from({ length: 34 }, (_, k) => ({ kind: k, red: false })),
  { kind: 4, red: true },
  { kind: 13, red: true },
  { kind: 22, red: true },
]

const SUIT = 'mps'
const HONOR = '東南西北白發中'
const kindStr = (k: Kind) => (k >= 27 ? HONOR[k - 27] : `${numOf(k)}${SUIT[Math.floor(k / 9)]}`)

/** おすすめの牌に印をつける */
function bestMarks(hand: QTile[], best: Kind[]): Record<number, HandMark> {
  const m: Record<number, HandMark> = {}
  hand.forEach((t, i) => {
    if (best.includes(t.kind)) m[i] = 'ans'
  })
  return m
}

/** スクショの中の1枚の牌を切り出して見せる */
function TileCrop({ img, box }: { img: LoadedImage; box: Box }) {
  const { w, h } = img.raw
  const pos = (v: number, total: number, region: number) => (total - region <= 0 ? 0 : (v / (total - region)) * 100)
  return (
    <div
      className="r-crop"
      style={{
        aspectRatio: `${box.w} / ${box.h}`,
        backgroundImage: `url(${img.url})`,
        backgroundSize: `${(w / box.w) * 100}% auto`,
        backgroundPosition: `${pos(box.x, w, box.w)}% ${pos(box.y, h, box.h)}%`,
      }}
    />
  )
}

/** 牌を選ぶパレット */
function Palette({
  title,
  onPick,
  onClose,
  allowClear,
  preview,
}: {
  title: string
  onPick: (t: QTile | null) => void
  onClose: () => void
  allowClear?: boolean
  preview?: React.ReactNode
}) {
  const rows = [ALL_KEYS.slice(0, 9), ALL_KEYS.slice(9, 18), ALL_KEYS.slice(18, 27), ALL_KEYS.slice(27, 34), ALL_KEYS.slice(34)]
  return (
    <div className="q-sheet" onClick={onClose}>
      <div className="r-palette" onClick={(e) => e.stopPropagation()}>
        <div className="r-palette-head">
          {preview}
          <div className="r-palette-title">{title}</div>
        </div>
        {rows.map((row, i) => (
          <div key={i} className={`r-palette-row ${i === 4 ? 'red' : ''}`}>
            {i === 4 ? <span className="r-palette-label">赤5</span> : null}
            {row.map((t) => (
              <button
                key={keyOf(t.kind, t.red)}
                className="r-palette-tile"
                onClick={() => {
                  playSound('select')
                  onPick(t)
                }}
              >
                <TileView kind={t.kind} red={t.red} />
                <TileName kind={t.kind} />
              </button>
            ))}
          </div>
        ))}
        <div className="r-palette-foot">
          {allowClear ? (
            <button className="btn btn-sub" onClick={() => onPick(null)}>
              分からない
            </button>
          ) : null}
          <button className="btn btn-sub" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}

type DragMode = 'move' | 'l' | 'r' | 't' | 'b'

/** スクショと、手牌の枠（ドラッグで動かせる） */
function ImageEditor({
  img,
  strip,
  onChange,
  onCommit,
  onTapBox,
  readings,
  labels,
  selected,
}: {
  img: LoadedImage
  strip: Strip
  onChange: (s: Strip) => void
  onCommit: (s: Strip) => void
  onTapBox: (i: number) => void
  readings: (Reading | null)[]
  labels: (QTile | null)[]
  selected: number | null
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ mode: DragMode; sx: number; sy: number; s0: Strip; moved: boolean } | null>(null)
  const { w, h } = img.raw
  const pct = (v: number, total: number) => `${(v / total) * 100}%`
  const boxes = boxesOf(strip)

  const down = (mode: DragMode) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    drag.current = { mode, sx: e.clientX, sy: e.clientY, s0: strip, moved: false }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !ref.current) return
    const rect = ref.current.getBoundingClientRect()
    const dx = ((e.clientX - d.sx) * w) / rect.width
    const dy = ((e.clientY - d.sy) * h) / rect.height
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 6) d.moved = true
    if (!d.moved) return
    const s = { ...d.s0 }
    const minW = 20
    const minH = 10
    if (d.mode === 'move') {
      const bw = s.x1 - s.x0
      const bh = s.y1 - s.y0
      s.x0 = Math.min(Math.max(0, d.s0.x0 + dx), w - bw)
      s.x1 = s.x0 + bw
      s.y0 = Math.min(Math.max(0, d.s0.y0 + dy), h - bh)
      s.y1 = s.y0 + bh
    } else if (d.mode === 'l') s.x0 = Math.min(Math.max(0, d.s0.x0 + dx), s.x1 - minW)
    else if (d.mode === 'r') s.x1 = Math.max(Math.min(w, d.s0.x1 + dx), s.x0 + minW)
    else if (d.mode === 't') s.y0 = Math.min(Math.max(0, d.s0.y0 + dy), s.y1 - minH)
    else if (d.mode === 'b') s.y1 = Math.max(Math.min(h, d.s0.y1 + dy), s.y0 + minH)
    onChange(s)
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved && d.mode === 'move' && ref.current) {
      // ほとんど動かさずに離した → その位置の牌をタップした
      const rect = ref.current.getBoundingClientRect()
      const x = ((e.clientX - rect.left) * w) / rect.width
      const i = boxes.findIndex((b) => x >= b.x && x < b.x + b.w)
      if (i >= 0) onTapBox(i)
      return
    }
    onCommit(strip)
  }

  return (
    <div className="r-image" ref={ref}>
      <img src={img.url} alt="読み込んだスクショ" draggable={false} />
      <div
        className="r-strip"
        style={{ left: pct(strip.x0, w), top: pct(strip.y0, h), width: pct(strip.x1 - strip.x0, w), height: pct(strip.y1 - strip.y0, h) }}
        onPointerDown={down('move')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {boxes.map((b, i) => {
          const r = readings[i]
          const cls = labels[i] ? (r && !r.sure && !r.key ? 'unknown' : r && !r.sure ? 'unsure' : 'ok') : 'unknown'
          return (
            <div
              key={i}
              className={`r-box ${cls} ${selected === i ? 'sel' : ''}`}
              style={{ left: pct(b.x - strip.x0, strip.x1 - strip.x0), width: pct(b.w, strip.x1 - strip.x0) }}
            />
          )
        })}
        {(['l', 'r', 't', 'b'] as DragMode[]).map((m) => (
          <div key={m} className={`r-handle r-handle-${m}`} onPointerDown={down(m)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        ))}
      </div>
    </div>
  )
}

/** 手牌の部分の拡大（枠が牌に合っているか確かめる。牌をタップすると名前を直せる） */
function StripZoom({
  img,
  strip,
  labels,
  readings,
  selected,
  onTapBox,
}: {
  img: LoadedImage
  strip: Strip
  labels: (QTile | null)[]
  readings: (Reading | null)[]
  selected: number | null
  onTapBox: (i: number) => void
}) {
  const { w, h } = img.raw
  const sw = strip.x1 - strip.x0
  const sh = strip.y1 - strip.y0
  // 帯のまわりを少し広く見せる
  const rx0 = Math.max(0, strip.x0 - sw * 0.03)
  const rx1 = Math.min(w, strip.x1 + sw * 0.03)
  const ry0 = Math.max(0, strip.y0 - sh * 0.2)
  const ry1 = Math.min(h, strip.y1 + sh * 0.2)
  const rw = rx1 - rx0
  const rh = ry1 - ry0
  const pos = (v: number, total: number, region: number) => (total - region <= 0 ? 0 : (v / (total - region)) * 100)
  const style: React.CSSProperties = {
    aspectRatio: `${rw} / ${rh}`,
    backgroundImage: `url(${img.url})`,
    backgroundSize: `${(w / rw) * 100}% auto`,
    backgroundPosition: `${pos(rx0, w, rw)}% ${pos(ry0, h, rh)}%`,
  }
  const pct = (v: number, total: number) => `${(v / total) * 100}%`
  return (
    <div className="r-zoom" style={style}>
      {boxesOf(strip).map((b, i) => {
        const r = readings[i]
        const cls = !labels[i] ? 'unknown' : r && !r.sure ? 'unsure' : 'ok'
        return (
          <button
            key={i}
            className={`r-zbox ${cls} ${selected === i ? 'sel' : ''}`}
            style={{ left: pct(b.x - rx0, rw), top: pct(b.y - ry0, rh), width: pct(b.w, rw), height: pct(b.h, rh) }}
            onClick={() => onTapBox(i)}
            aria-label={`${i + 1}枚目`}
          />
        )
      })}
    </div>
  )
}

export function ReviewScreen({ onBack, showNames }: { onBack: () => void; showNames: boolean }) {
  const [img, setImg] = useState<LoadedImage | null>(null)
  const [strip, setStrip] = useState<Strip | null>(null)
  const [labels, setLabels] = useState<(QTile | null)[]>([])
  const [readings, setReadings] = useState<(Reading | null)[]>([])
  const [userSet, setUserSet] = useState<boolean[]>([])
  const [store, setStore] = useState<TemplateStore>(loadStore)
  const [manual, setManual] = useState(false)
  const [melds, setMelds] = useState<Meld[]>([])
  const [dora, setDora] = useState<Kind[]>([])
  const [rw, setRw] = useState<0 | 1>(0)
  const [sw, setSw] = useState<0 | 1 | 2 | 3>(1)
  const [played, setPlayed] = useState<number | null>(null)
  const [palette, setPalette] = useState<null | { t: 'tile'; i: number } | { t: 'add' } | { t: 'dora' } | { t: 'meld'; m: 'chi' | 'pon' | 'minkan' }>(null)
  const [analyzed, setAnalyzed] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => () => {
    if (img) URL.revokeObjectURL(img.url)
  }, [img])

  const prepared = useMemo(() => prepare(store), [store])

  /** 枠に合わせて、牌を見分け直す（あなたが教えた牌はそのまま） */
  const recognize = (im: LoadedImage, s: Strip, keepUser: boolean) => {
    const boxes = boxesOf(s)
    const rs = boxes.map((b) => classify(im.raw, b, prepared))
    setReadings(rs)
    setLabels((old) =>
      rs.map((r, i) => {
        if (keepUser && userSet[i] && old[i]) return old[i]
        return r.key ? { kind: parseKey(r.key).kind, red: parseKey(r.key).red } : null
      }),
    )
    if (!keepUser) setUserSet(boxes.map(() => false))
    else setUserSet((u) => boxes.map((_, i) => u[i] ?? false))
  }

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setError('')
    setMessage('')
    try {
      const im = await loadImageFile(f)
      const s = detectStrip(im.raw) ?? {
        x0: im.raw.w * 0.1,
        x1: im.raw.w * 0.85,
        y0: im.raw.h * 0.8,
        y1: im.raw.h * 0.95,
        count: 14,
        gapAfter: 13,
        gap: im.raw.w * 0.01,
      }
      setImg(im)
      setStrip(s)
      setManual(false)
      setPlayed(null)
      setAnalyzed(false)
      recognize(im, s, false)
      setMessage(detectStrip(im.raw) ? '手牌の場所を見つけました。枠がずれていたら、指で動かして合わせてください。' : '手牌の場所を見つけられませんでした。枠を手牌に合わせてください。')
    } catch (e) {
      setError(e instanceof Error ? e.message : '画像を読み込めませんでした')
    }
  }

  /** 枠を少しずつ動かす（指でのドラッグが難しいとき用） */
  const nudge = (dx: number, dy: number, dw: number, dh: number) => {
    if (!strip || !img) return
    const step = Math.max(1, img.raw.w * 0.004)
    const s = { ...strip }
    s.x0 = Math.max(0, s.x0 + dx * step)
    s.x1 = Math.min(img.raw.w, s.x1 + dx * step + dw * step)
    s.y0 = Math.max(0, s.y0 + dy * step)
    s.y1 = Math.min(img.raw.h, s.y1 + dy * step + dh * step)
    if (s.x1 - s.x0 < 20 || s.y1 - s.y0 < 10) return
    setStrip(s)
    recognize(img, s, true)
    setAnalyzed(false)
  }

  const changeCount = (d: number) => {
    if (!strip || !img) return
    const count = Math.min(14, Math.max(1, strip.count + d))
    const s = { ...strip, count, gapAfter: strip.gapAfter !== null ? count - 1 : null }
    setStrip(s)
    recognize(img, s, false)
    setAnalyzed(false)
  }

  const toggleGap = () => {
    if (!strip || !img) return
    const tw = (strip.x1 - strip.x0) / strip.count
    const s = strip.gapAfter !== null ? { ...strip, gapAfter: null, gap: 0 } : { ...strip, gapAfter: strip.count - 1, gap: tw * 0.35 }
    setStrip(s)
    recognize(img, s, true)
  }

  const setTile = (i: number, t: QTile | null) => {
    setLabels((l) => l.map((x, j) => (j === i ? t : x)))
    setUserSet((u) => u.map((x, j) => (j === i ? t !== null : x)))
    setAnalyzed(false)
  }

  const hand: QTile[] = labels.filter((t): t is QTile => !!t)
  const unknownCount = labels.filter((t) => !t).length
  const unsureCount = readings.filter((r, i) => r && labels[i] && !r.sure && !userSet[i]).length

  const input = { hand, melds, doraIndicators: dora, rw, sw, played }
  const analysis = useMemo(() => (analyzed ? analyzePosition(input) : null), [analyzed, hand.map((t) => keyOf(t.kind, t.red)).join(','), melds, dora, rw, sw, played])

  const runAnalysis = () => {
    setPlayed(null)
    setError('')
    // 見本を覚える：あなたが教えた牌と、まだ見本の少ない牌
    if (img && strip) {
      const boxes = boxesOf(strip)
      let s = store
      let learned = 0
      labels.forEach((t, i) => {
        if (!t || !boxes[i]) return
        const k = keyOf(t.kind, t.red)
        const have = s.items.filter((x) => x.k === k).length
        if (userSet[i] || have < 2) {
          const before = s.items.length
          s = addTemplate(s, k, featureForLearning(img.raw, boxes[i]))
          if (s.items.length !== before || userSet[i]) learned++
        }
      })
      if (s !== store) {
        setStore(s)
        saveStore(s)
      }
      setMessage(learned > 0 ? `牌の見本を覚えました（${knownKinds(s)}/37種類）。次のスクショから、自動で見分けやすくなります。` : '')
    }
    playSound('tap')
    setAnalyzed(true)
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const pickFromPalette = (t: QTile | null) => {
    const p = palette
    if (!p) return
    if (p.t === 'tile') {
      setTile(p.i, t)
      // 次の「？」や自信のない牌へ進む
      const next = labels.findIndex((x, j) => j > p.i && (!x || (readings[j] && !readings[j]!.sure && !userSet[j])))
      setPalette(next >= 0 ? { t: 'tile', i: next } : null)
    } else if (p.t === 'add') {
      if (t) setLabels((l) => [...l, t])
      setUserSet((u) => [...u, false])
      setAnalyzed(false)
    } else if (p.t === 'dora') {
      if (t) setDora((d) => [...d, t.kind].slice(0, 5))
      setPalette(null)
    } else if (p.t === 'meld' && t) {
      const k = t.kind
      if (p.m === 'chi') {
        if (k >= 27 || numOf(k) > 7) {
          setError('チーは、数牌の連続した3枚です。いちばん小さい牌（1〜7）を選んでください。')
          setPalette(null)
          return
        }
        setMelds((m) => [...m, { t: 'chi', k: `${numOf(k)}${numOf(k) + 1}${numOf(k) + 2}${SUIT[Math.floor(k / 9)]}` }])
      } else {
        const s = kindStr(k)
        const one = k >= 27 ? s : s.slice(0, 1)
        const suit = k >= 27 ? '' : s.slice(1)
        const n = p.m === 'pon' ? 3 : 4
        setMelds((m) => [...m, { t: p.m === 'pon' ? 'pon' : 'minkan', k: k >= 27 ? one.repeat(n) : `${one.repeat(n)}${suit}` }])
      }
      setPalette(null)
      setAnalyzed(false)
    } else setPalette(null)
  }

  const resetStore = () => {
    const s = emptyStore()
    setStore(s)
    saveStore(s)
    setConfirmReset(false)
    if (img && strip) recognize(img, strip, true)
  }

  const handStr = tilesToString(hand)
  const pseudoQ: DiscardQ | null =
    analysis && analysis.ok && analysis.mode === 'discard'
      ? {
          type: 'discard',
          pattern: 'A1',
          prompt: '',
          why: '',
          hand: handStr,
          melds,
          sit: { dora: dora.map(kindStr).join('') },
          answers: analysis.best.map(kindStr).join(''),
          check: 'eff',
        }
      : null

  return (
    <NamesContext.Provider value={showNames}>
      <div className="page quiz review">
        <div className="page-head">
          <button className="icon-btn" onClick={onBack} aria-label="もどる">
            ←
          </button>
          <h2>局面の振り返り</h2>
        </div>

        <div className="q-hero small">
          <div className="q-hero-sub">
            雀魂などの対局のスクショを読み込むと、その局面の<b>最善の切り方と理由</b>を出します。画像はスマホの外に送りません。
            牌の見分け方は、あなたが牌の名前を教えるほど覚えていきます。
          </div>
        </div>

        <div className="q-menu">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0] ?? undefined)} />
          <button className="btn btn-main" onClick={() => fileRef.current?.click()}>
            📷 スクショを選ぶ
          </button>
          <button
            className="btn btn-sub"
            onClick={() => {
              setManual(true)
              setImg(null)
              setStrip(null)
              setLabels([])
              setReadings([])
              setUserSet([])
              setAnalyzed(false)
              setMessage('')
            }}
          >
            ✏️ スクショなしで手牌を入力
          </button>
        </div>
        {!img && !manual ? (
          <div className="r-tip">
            <b>スクショの撮り方（雀魂）</b>：振り返りたい局面（牌を切る前）で、iPhoneの<b>サイドボタンと音量を上げるボタン</b>を同時に押します。
            手牌が画面の下に、はっきり写っているものを選んでください。
          </div>
        ) : null}
        {error ? <div className="r-error">{error}</div> : null}
        {message ? <div className="r-message">{message}</div> : null}

        {img && strip ? (
          <section className="r-sec">
            <h3 className="q-h">① 手牌の場所</h3>
            <ImageEditor
              img={img}
              strip={strip}
              onChange={setStrip}
              onCommit={(s) => {
                recognize(img, s, true)
                setAnalyzed(false)
              }}
              onTapBox={(i) => setPalette({ t: 'tile', i })}
              readings={readings}
              labels={labels}
              selected={palette?.t === 'tile' ? palette.i : null}
            />
            <div className="q-row-label r-zoom-label">手牌の拡大（枠が牌に合っているか確かめてください）</div>
            <StripZoom
              img={img}
              strip={strip}
              labels={labels}
              readings={readings}
              selected={palette?.t === 'tile' ? palette.i : null}
              onTapBox={(i) => setPalette({ t: 'tile', i })}
            />
            <div className="r-controls">
              <span>位置</span>
              {(
                [
                  ['◀', -1, 0, 0, 0],
                  ['▶', 1, 0, 0, 0],
                  ['▲', 0, -1, 0, 0],
                  ['▼', 0, 1, 0, 0],
                  ['幅−', 0, 0, -1, 0],
                  ['幅＋', 0, 0, 1, 0],
                  ['高さ−', 0, 0, 0, -1],
                  ['高さ＋', 0, 0, 0, 1],
                ] as [string, number, number, number, number][]
              ).map(([l, dx, dy, dw, dh]) => (
                <button key={l} className="chip r-nudge" onClick={() => nudge(dx, dy, dw, dh)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="r-controls">
              <span>枚数</span>
              <button className="chip" onClick={() => changeCount(-1)} aria-label="1枚減らす">
                −
              </button>
              <b>{strip.count}</b>
              <button className="chip" onClick={() => changeCount(1)} aria-label="1枚増やす">
                ＋
              </button>
              <button className={`chip ${strip.gapAfter !== null ? 'on' : ''}`} onClick={toggleGap}>
                ツモ牌を離す
              </button>
            </div>
            <div className="r-help">黄色い枠をドラッグで移動、端の丸で大きさを変えられます。枠の中の牌をタップすると、名前を直せます。</div>
          </section>
        ) : null}

        {img || manual ? (
          <section className="r-sec">
            <h3 className="q-h">② 読み取った手牌{manual ? '（入力）' : ''}</h3>
            <div className="r-tiles">
              {labels.map((t, i) => {
                const r = readings[i]
                const unsure = !!t && !!r && !r.sure && !userSet[i]
                return (
                  <button
                    key={i}
                    className={`r-tile ${t ? '' : 'unknown'} ${unsure ? 'unsure' : ''}`}
                    onClick={() => (manual ? setLabels((l) => l.filter((_, j) => j !== i)) : setPalette({ t: 'tile', i }))}
                  >
                    {t ? <TileView kind={t.kind} red={t.red} /> : <span className="r-q">？</span>}
                    {t && showNames ? <TileName kind={t.kind} className="q-name dark" /> : null}
                  </button>
                )
              })}
              {manual && labels.length < 14 ? (
                <button className="r-tile add" onClick={() => setPalette({ t: 'add' })}>
                  <span className="r-q">＋</span>
                </button>
              ) : null}
            </div>
            <div className="r-help">
              {manual
                ? '「＋」で牌を足します。牌をタップすると消せます。左から順に入れて、最後の1枚がツモ牌です。'
                : unknownCount > 0
                  ? `「？」の牌が${unknownCount}枚あります。タップして名前を教えてください（教えた牌は次から自動で見分けます）。`
                  : unsureCount > 0
                    ? `橙色の枠の牌（${unsureCount}枚）は、見分けに自信がありません。合っているか確認してください。`
                    : 'すべての牌を見分けました。合っているか確認してください。'}
            </div>
            {!manual ? (
              <div className="r-store">
                覚えた牌の見本：{knownKinds(store)}/37種類
                {confirmReset ? (
                  <>
                    <button className="link-btn" onClick={resetStore}>
                      消す
                    </button>
                    <button className="link-btn" onClick={() => setConfirmReset(false)}>
                      やめる
                    </button>
                  </>
                ) : store.items.length > 0 ? (
                  <button className="link-btn" onClick={() => setConfirmReset(true)}>
                    見本を消す
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {img || manual ? (
          <section className="r-sec">
            <h3 className="q-h">③ 局面</h3>
            <div className="r-card">
              <div className="r-row">
                <span className="r-label">ドラ表示牌</span>
                <span className="r-list">
                  {dora.map((k, i) => (
                    <button key={i} className="r-mini" onClick={() => setDora((d) => d.filter((_, j) => j !== i))} aria-label="消す">
                      <TileView kind={k} className="tile-xs" />
                    </button>
                  ))}
                  <button className="chip" onClick={() => setPalette({ t: 'dora' })}>
                    ＋ 追加
                  </button>
                </span>
              </div>
              <div className="r-row">
                <span className="r-label">場風</span>
                <span className="chips">
                  {[0, 1].map((v) => (
                    <button key={v} className={`chip ${rw === v ? 'on' : ''}`} onClick={() => setRw(v as 0 | 1)}>
                      {WIND_JP[v]}場（{WIND_BA[v]}）
                    </button>
                  ))}
                </span>
              </div>
              <div className="r-row">
                <span className="r-label">自風</span>
                <span className="chips">
                  {[0, 1, 2, 3].map((v) => (
                    <button key={v} className={`chip ${sw === v ? 'on' : ''}`} onClick={() => setSw(v as 0 | 1 | 2 | 3)}>
                      {WIND_JP[v]}（{WIND_CHA[v]}）{v === 0 ? '・親' : ''}
                    </button>
                  ))}
                </span>
              </div>
              <div className="r-row">
                <span className="r-label">副露（鳴いた牌）</span>
                <span className="r-list">
                  {melds.map((m, i) => (
                    <button key={i} className="r-mini meld" onClick={() => setMelds((x) => x.filter((_, j) => j !== i))} aria-label="消す">
                      {[...m.k.matchAll(/([0-9])|([東南西北白發中])/g)].map((x, j) => {
                        const suit = m.k.replace(/[^mps]/g, '')
                        const k = x[2] ? 27 + HONOR.indexOf(x[2]) : SUIT.indexOf(suit) * 9 + Number(x[1]) - 1
                        return <TileView key={j} kind={k} className="tile-xs" />
                      })}
                    </button>
                  ))}
                  <button className="chip" onClick={() => setPalette({ t: 'meld', m: 'chi' })}>
                    ＋チー
                  </button>
                  <button className="chip" onClick={() => setPalette({ t: 'meld', m: 'pon' })}>
                    ＋ポン
                  </button>
                  <button className="chip" onClick={() => setPalette({ t: 'meld', m: 'minkan' })}>
                    ＋カン
                  </button>
                </span>
              </div>
              <div className="r-help">ドラ・副露は、タップで消せます。チーは、いちばん小さい牌を選びます（345なら3）。</div>
            </div>
            <div className="q-actions">
              <button className="btn btn-main" disabled={hand.length === 0} onClick={runAnalysis}>
                🔎 この局面を分析する
              </button>
            </div>
          </section>
        ) : null}

        {analysis ? (
          <section className="r-sec" ref={resultRef}>
            <h3 className="q-h">④ 分析結果</h3>
            {!analysis.ok ? (
              <div className="r-error">{analysis.error}</div>
            ) : (
              <>
                {analysis.mode === 'discard' ? (
                  <div className="q-show">
                    <div className="q-row-label">実際に切った牌をタップすると、その一打を評価します</div>
                    <HandRow
                      tiles={handStr}
                      selected={played}
                      onPick={(i) => {
                        playSound('select')
                        setPlayed(i === played ? null : i)
                      }}
                      marks={bestMarks(hand, analysis.best)}
                      draw={hand.length % 3 === 2 && melds.length === 0}
                    />
                  </div>
                ) : null}
                {analysis.verdict ? (
                  <div className={`q-result ${analysis.verdict.label === '最善' ? 'ok' : analysis.verdict.label === '良い' ? 'accept' : 'ng'}`}>
                    <div className="q-result-mark">
                      {analysis.verdict.label === '最善' ? '⭕' : analysis.verdict.label === '良い' ? '🔶' : '❌'} {analysis.verdict.label}
                    </div>
                    {analysis.verdict.lines.map((l, i) => (
                      <div key={i} className="q-result-line">
                        {rd(l)}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="q-why">
                  <h4>{analysis.mode === 'discard' ? 'この局面の最善' : 'この手の状態'}</h4>
                  {analysis.lines.map((l, i) => (
                    <p key={i}>{rd(l)}</p>
                  ))}
                </div>
                {pseudoQ ? <DiscardExplain q={pseudoQ} pickKind={played !== null && hand[played] ? hand[played].kind : null} /> : null}
                {analysis.now ? (
                  <div className="q-explain">
                    <div className="q-explain-title">🔎 引くと進む牌（エンジンで計算）</div>
                    <div className="q-explain-sub">
                      {shantenText(analysis.now.shanten)}・{analysis.now.tiles.length}種 {analysis.now.total}枚：
                      {analysis.now.tiles.map((t) => `${kindLabel(t.kind)}×${t.remaining}`).join('、')}
                    </div>
                  </div>
                ) : null}
                {analysis.patterns.length > 0 ? (
                  <div className="q-memo">
                    <div className="q-memo-head">🔑 関係する「覚える型」（定石クイズ）</div>
                    {analysis.patterns.map((id) => (
                      <button key={id} className="link-btn r-pattern" onClick={() => setSheet(id)}>
                        {id}｜{rd(PATTERN_BY_ID[id].name)} ›
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="r-help">
                  ※ 最善は、受け入れ枚数（引くと進む牌の数）から出しています。相手のリーチや点数状況は考えていません。
                </div>
              </>
            )}
          </section>
        ) : null}

        {palette ? (
          <Palette
            title={
              palette.t === 'tile'
                ? `${palette.i + 1}枚目の牌は？`
                : palette.t === 'add'
                  ? '手牌に足す牌'
                  : palette.t === 'dora'
                    ? 'ドラ表示牌'
                    : palette.m === 'chi'
                      ? 'チーした順子のいちばん小さい牌'
                      : palette.m === 'pon'
                        ? 'ポンした牌'
                        : 'カンした牌'
            }
            onPick={pickFromPalette}
            onClose={() => setPalette(null)}
            allowClear={palette.t === 'tile'}
            preview={palette.t === 'tile' && img && strip && boxesOf(strip)[palette.i] ? <TileCrop img={img} box={boxesOf(strip)[palette.i]} /> : undefined}
          />
        ) : null}

        {sheet ? (
          <div className="q-sheet" onClick={() => setSheet(null)}>
            <div className="q-sheet-card" onClick={(e) => e.stopPropagation()}>
              <PatternLesson p={PATTERN_BY_ID[sheet]} />
              <button className="btn btn-main" onClick={() => setSheet(null)}>
                閉じる
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </NamesContext.Provider>
  )
}
