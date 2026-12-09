// 順位と点差の計算（見えている点数・本場・供託から）。エンジンの順位決め（同点は最初の親に近い方が上）に合わせる。
import { calcPayment } from '../engine/yaku'
import type { CoachView } from './view'

/** 各席の順位（1〜4）。同点は最初の親に近い席が上 */
export function rankIn(scores: number[], startDealer: number): number[] {
  const order = [0, 1, 2, 3].sort((a, b) => (scores[b] !== scores[a] ? scores[b] - scores[a] : ((a - startDealer + 4) % 4) - ((b - startDealer + 4) % 4)))
  const r = [0, 0, 0, 0]
  order.forEach((seat, i) => (r[seat] = i + 1))
  return r
}

export const scoresOf = (v: CoachView) => v.players.map((p) => p.score)
export const myRankIn = (v: CoachView, scores: number[]) => rankIn(scores, v.startDealer)[0]

/** 和了の候補（翻・符）を、基本点の小さい順に並べたもの */
export interface HandCand {
  han: number
  fu: number
  base: number
  label: string
}
export function handCands(kiriage: boolean): HandCand[] {
  const out: HandCand[] = []
  const seen = new Set<number>()
  const baseOf = (han: number, fu: number) => {
    if (han >= 13) return 8000
    if (han >= 11) return 6000
    if (han >= 8) return 4000
    if (han >= 6) return 3000
    if (han >= 5) return 2000
    const b = fu * 2 ** (han + 2)
    return b >= 2000 || (kiriage && b >= 1920) ? 2000 : b
  }
  for (let han = 1; han <= 13; han++)
    for (const fu of han <= 4 ? [30, 40, 50, 60] : [30]) {
      const b = baseOf(han, fu)
      if (seen.has(b)) continue
      seen.add(b)
      const label = han >= 13 ? '役満' : han >= 11 ? '三倍満' : han >= 8 ? '倍満' : han >= 6 ? '跳満' : b >= 2000 ? '満貫' : `${han}翻${fu}符`
      out.push({ han, fu, base: b, label })
    }
  return out.sort((a, b) => a.base - b.base)
}

export interface Outcome {
  delta: number[]
  /** ロンの支払い・ツモの合計など、表示用の点数 */
  text: string
}

/** 自分（席0）が和了したときの点数移動（本場・供託を含む）。from=null はツモ */
export function winOutcome(v: CoachView, base: number, from: number | null): Outcome {
  const dealer = v.isDealer
  const delta = [0, 0, 0, 0]
  const stick = v.riichiSticks * 1000
  if (from !== null) {
    const p = calcPayment(base, dealer, false, v.honba).ron!
    delta[0] += p + stick
    delta[from] -= p
    return { delta, text: `${p}点` }
  }
  const p = calcPayment(base, dealer, true, v.honba)
  for (let i = 1; i < 4; i++) {
    const pay = dealer ? p.tsumoChild! : i === v.dealerSeat ? p.tsumoDealer! : p.tsumoChild!
    delta[i] -= pay
    delta[0] += pay
  }
  delta[0] += stick
  return { delta, text: dealer ? `${p.tsumoChild}点オール` : `${p.tsumoChild}-${p.tsumoDealer}点` }
}

/** 他家 seat が和了して自分が放銃したときの失点（点数は base から） */
export function dealInDelta(v: CoachView, seat: number, base: number): number[] {
  const p = calcPayment(base, v.dealerSeat === seat, false, v.honba).ron!
  const d = [0, 0, 0, 0]
  d[seat] += p
  d[0] -= p
  return d
}

export const add = (a: number[], b: number[]) => a.map((x, i) => x + b[i])
