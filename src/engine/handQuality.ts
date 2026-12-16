// HandEvaluator / LookaheadEngine：
// 「次のツモ」まで先読みして、手の質（良形テンパイになりやすいか・次の受け入れの広さ）を測る。
// ・使うのは自分の手牌と、見えている牌の枚数だけ（山の並び・他家の手牌は使わない）
// ・数字は確率ではなく、比べるための相対的な評価値

import { shanten, waitingKinds } from './shanten'
import type { Kind } from './tiles'

export interface WaitShape {
  /** 待ちの種類の数 */
  kinds: number
  /** 待ちの残り枚数（見えている牌と自分の手牌を引いた数） */
  remaining: number
  /** 良形（両面以上：2種類以上の待ちで、シャンポンだけではない） */
  good: boolean
}

export interface HandQuality {
  /** 1シャンテン：次の有効牌を引いたときに良形テンパイになる割合（有効牌の枚数で重みづけ） */
  goodTenpaiRate: number | null
  /** 1シャンテン：テンパイしたときの平均の待ち枚数 */
  avgWaits: number | null
  /** 2シャンテン以上：有効牌を引いた後の、次の受け入れ枚数の平均（2段目の受け入れ） */
  nextUkeire: number | null
  /** 1シャンテンの形の名前（ヘッドレス・くっつき・完全イーシャンテン など） */
  iishantenType: string | null
}

/** 13枚のテンパイ形の待ちを調べる */
export function waitShape(counts: number[], meldCount: number, visible: number[]): WaitShape {
  const ws = waitingKinds(counts, meldCount)
  let remaining = 0
  for (const w of ws) remaining += Math.max(0, 4 - counts[w] - visible[w])
  const allPairs = ws.length > 0 && ws.every((w) => counts[w] === 2)
  return { kinds: ws.length, remaining, good: ws.length >= 2 && !allPairs }
}

/** 13枚の手で、有効牌を1枚ずつ引いたと仮定して、最善の打牌をした後を調べる */
export function lookahead(counts: number[], meldCount: number, visible: number[], sh: number, ukeireKinds: { kind: Kind; remaining: number }[]): HandQuality {
  const q: HandQuality = { goodTenpaiRate: null, avgWaits: null, nextUkeire: null, iishantenType: null }
  if (sh === 1) {
    let w = 0
    let good = 0
    let waits = 0
    for (const u of ukeireKinds) {
      if (u.remaining <= 0) continue
      counts[u.kind]++
      let best: WaitShape | null = null
      for (let k = 0; k < 34; k++) {
        if (counts[k] === 0) continue
        counts[k]--
        if (shanten(counts, meldCount) === 0) {
          // 引いた牌そのものの残りは1枚減る
          visible[u.kind]++
          const ws = waitShape(counts, meldCount, visible)
          visible[u.kind]--
          if (!best || score(ws) > score(best)) best = ws
        }
        counts[k]++
      }
      counts[u.kind]--
      if (!best) continue
      w += u.remaining
      if (best.good) good += u.remaining
      waits += u.remaining * best.remaining
    }
    if (w > 0) {
      q.goodTenpaiRate = good / w
      q.avgWaits = waits / w
    }
    q.iishantenType = iishantenType(counts, meldCount, q.goodTenpaiRate)
  } else if (sh === 2) {
    let w = 0
    let sum = 0
    for (const u of ukeireKinds) {
      if (u.remaining <= 0) continue
      counts[u.kind]++
      visible[u.kind]++
      let best = 0
      for (let k = 0; k < 34; k++) {
        if (counts[k] === 0) continue
        counts[k]--
        const s2 = shanten(counts, meldCount)
        if (s2 === 1) {
          let tot = 0
          for (let x = 0; x < 34; x++) {
            if (counts[x] >= 4) continue
            const rem = Math.max(0, 4 - counts[x] - visible[x])
            counts[x]++
            if (shanten(counts, meldCount) === 0) tot += rem
            counts[x]--
          }
          if (tot > best) best = tot
        }
        counts[k]++
      }
      visible[u.kind]--
      counts[u.kind]--
      w += u.remaining
      sum += u.remaining * best
    }
    if (w > 0) q.nextUkeire = sum / w
  }
  return q
}

function score(ws: WaitShape): number {
  return ws.remaining * (ws.good ? 1.4 : 1) + ws.kinds
}

/** 1シャンテンの形の分類（説明用）。13枚と、良形テンパイ率から決める */
export function iishantenType(counts: number[], meldCount: number, goodRate: number | null = null): string {
  let pairs = 0
  for (let k = 0; k < 34; k++) if (counts[k] >= 2) pairs++
  if (meldCount === 0 && shanten(counts, 0) === 1 && pairs >= 5) return '七対子イーシャンテン'
  const shape = goodRate === null ? '' : goodRate >= 0.85 ? '（両面＋両面）' : goodRate >= 0.4 ? '（両面＋愚形）' : '（愚形が多い）'
  if (pairs === 0) return `ヘッドレス${shape}`
  if (pairs >= 2 && goodRate !== null && goodRate >= 0.85) return '完全イーシャンテンに近い良い形'
  if (pairs >= 3) return `対子が多い形${shape}`
  return `イーシャンテン${shape}`
}
