// ExpectedValue（高度な期待値計算）：1シャンテンの手の打点を、有効牌ごとに「引いたあとのテンパイ形」から計算する。
// ・有効牌を1枚ずつ引いたと仮定し、最も得なテンパイ（待ち枚数×打点が最大）を選び、その待ちを点数計算する
// ・有効牌の残り枚数で重みづけした平均を「テンパイしたときの打点」とする
// ・役がなくなる（鳴いている手で役なし）テンパイは、打点ではなく「和了れる割合」を下げる
// ・使うのは自分の手牌と見えている牌の枚数だけ。値は比べるための目安で、確率ではない

import type { DiscardEval } from './analysis'
import { plainTileOf, waitDetails } from './analysis'
import { isOpen, visibleCounts, type GameState } from './game'
import { shanten, ukeire } from './shanten'
import { kindOf, toCounts, type Tile } from './tiles'

export interface OneShantenValue {
  /** テンパイしたときの平均打点（役のあるテンパイだけで平均） */
  points: number
  /** 有効牌のうち、役のあるテンパイになる割合（0〜1） */
  yakuRate: number
  /** テンパイしたときの平均の待ち枚数（役のある待ちだけ） */
  waits: number
}

const cache = new WeakMap<DiscardEval, Map<string, OneShantenValue | null>>()

/** 1シャンテンの打牌候補 e について、テンパイ後の打点を計算する（それ以外は null） */
export function oneShantenValue(s: GameState, seat: number, e: DiscardEval, riichi: boolean): OneShantenValue | null {
  if (e.shanten !== 1) return null
  const key = `${seat}:${riichi}:${s.players[seat].hand.length}`
  let m = cache.get(e)
  if (m?.has(key)) return m.get(key)!
  const v = compute(s, seat, e, riichi)
  if (!m) cache.set(e, (m = new Map()))
  m.set(key, v)
  return v
}

function compute(s: GameState, seat: number, e: DiscardEval, riichi: boolean): OneShantenValue | null {
  const p = s.players[seat]
  const meld = p.melds.length
  const open = isOpen(p)
  const closedRiichi = riichi && !open
  const hand13 = p.hand.slice()
  const i = hand13.indexOf(e.tile)
  if (i < 0) return null
  hand13.splice(i, 1)
  const visible = visibleCounts(s, seat)
  visible[e.kind]++
  let wSum = 0
  let ptsSum = 0
  let yakuW = 0
  let waitSum = 0
  for (const u of e.ukeire) {
    if (u.remaining <= 0) continue
    const drawn: Tile = plainTileOf(s, u.kind)
    const hand14 = [...hand13, drawn]
    const counts = toCounts(hand14)
    visible[u.kind]++
    let best: { ev: number; pts: number; waits: number } | null = null
    const tried = new Set<number>()
    for (const t of hand14) {
      const k = kindOf(t)
      if (tried.has(k)) continue
      tried.add(k)
      counts[k]--
      if (shanten(counts, meld) === 0) {
        const uk = ukeire(counts, meld, visible, 0)
        const h13 = hand14.slice()
        h13.splice(h13.indexOf(t), 1)
        const ws = waitDetails(s, seat, h13, uk.tiles)
        let n = 0
        let pts = 0
        for (const w of ws) {
          const val = closedRiichi ? w.riichiPoints * 1.15 : w.damaPoints
          if (val <= 0) continue
          n += w.remaining
          pts += w.remaining * val
        }
        if (n > 0 && (!best || n * (pts / n) > best.ev)) best = { ev: pts, pts: pts / n, waits: n }
      }
      counts[k]++
    }
    visible[u.kind]--
    wSum += u.remaining
    if (best) {
      yakuW += u.remaining
      ptsSum += u.remaining * best.pts
      waitSum += u.remaining * best.waits
    }
  }
  if (wSum === 0) return null
  return { points: yakuW ? Math.round(ptsSum / yakuW / 100) * 100 : 0, yakuRate: yakuW / wSum, waits: yakuW ? waitSum / yakuW : 0 }
}
