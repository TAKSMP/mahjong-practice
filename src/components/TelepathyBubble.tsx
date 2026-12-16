import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Thought } from '../engine/telepathy'

const KEY = 'mj-practice:tp-pos'
type Pos = { x: number; y: number } // 画面（.game）に対する割合 0〜1
type PosMap = Record<number, Pos>

function loadPos(): PosMap {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as PosMap
  } catch {
    return {}
  }
}
function savePos(m: PosMap) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m))
  } catch {
    /* 保存できなくても動かせる */
  }
}

/** ドラッグ直後のクリック（＝タップで進む）を1回だけ無視するための印 */
export let tpJustDragged = 0

/** 心の声のウインドウ。ドラッグで好きな位置へ動かせる（席ごとに位置を覚える） */
export function TelepathyBubble({ thought, name }: { thought: Thought; name: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<PosMap>(loadPos)
  const drag = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null)
  const here = pos[thought.seat]

  // 画面の大きさが変わってもはみ出さないように
  useEffect(() => {
    const el = ref.current
    const box = el?.offsetParent as HTMLElement | null
    if (!el || !box || !here) return
    const maxX = Math.max(0, 1 - el.offsetWidth / box.clientWidth)
    const maxY = Math.max(0, 1 - el.offsetHeight / box.clientHeight)
    if (here.x > maxX || here.y > maxY) setPos((m) => ({ ...m, [thought.seat]: { x: Math.min(here.x, maxX), y: Math.min(here.y, maxY) } }))
  }, [here, thought])

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('button')) return
    const el = ref.current
    const box = el?.offsetParent as HTMLElement | null
    if (!el || !box) return
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: el.offsetLeft, oy: el.offsetTop, moved: false }
    el.setPointerCapture(e.pointerId)
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const el = ref.current
    const box = el?.offsetParent as HTMLElement | null
    if (!d || d.id !== e.pointerId || !el || !box) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) < 6) return
    d.moved = true
    const W = box.clientWidth
    const H = box.clientHeight
    const x = Math.min(Math.max(0, d.ox + dx), W - el.offsetWidth) / W
    const y = Math.min(Math.max(0, d.oy + dy), H - el.offsetHeight) / H
    setPos((m) => ({ ...m, [thought.seat]: { x, y } }))
  }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (d.moved) {
      tpJustDragged = Date.now()
      setPos((m) => {
        savePos(m)
        return m
      })
    }
  }
  const reset = () => {
    setPos((m) => {
      const n = { ...m }
      delete n[thought.seat]
      savePos(n)
      return n
    })
  }

  const style = here ? { left: `${here.x * 100}%`, top: `${here.y * 100}%`, right: 'auto' } : undefined
  return (
    <div
      ref={ref}
      className={`tp-bubble tp-seat-${thought.seat} ${here ? 'tp-moved' : ''} ${drag.current?.moved ? 'tp-dragging' : ''}`}
      style={style}
      role="status"
      aria-live="polite"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div className="tp-head">
        <span className="tp-grip" aria-hidden>⠿</span>🔮 {name}の心の声
        {here ? (
          <button className="tp-reset" onClick={reset} aria-label="位置を元に戻す">↺</button>
        ) : null}
      </div>
      <div className="tp-body">
        {thought.lines.map((l, i) => (
          <p key={i} className={i === thought.lines.length - 1 ? 'tp-last' : ''}>{l}</p>
        ))}
      </div>
      <div className="tp-foot">ドラッグで移動 ／ タップで打牌 ▶</div>
    </div>
  )
}
