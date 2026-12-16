// OpponentAnalyzer：公開情報（河・副露・手出し／ツモ切り・巡目）だけから、
// 他家がテンパイしていそうか、どのくらい高そうかを推定する。
// 他家の手牌・山は一切見ない。値は確率ではなく 0〜1 の目安。

import { doraIndicators, isOpen, type GameState } from './game'
import { doraFromIndicator, isDragon, isHonor, isYaochu, kindLabel, kindOf, numOf, suitOf, type Kind } from './tiles'

export interface OpponentRead {
  seat: number
  /** テンパイしていそうな度合い（0〜1） */
  tenpai: number
  /** 高い手（満貫以上）かもしれない度合い（0〜1） */
  value: number
  /** 見えている役の候補（断定しない） */
  yakuHints: string[]
  /** 根拠（説明用） */
  reasons: string[]
}

const isYakuhai = (s: GameState, seat: number, k: Kind) => isDragon(k) || k === 27 + s.roundWind || k === 27 + ((seat - s.dealer + 4) % 4)

export function readOpponent(s: GameState, seat: number): OpponentRead {
  const p = s.players[seat]
  const reasons: string[] = []
  const yakuHints: string[] = []
  let tenpai = 0
  let value = 0
  const turns = p.discards.length
  if (p.riichi) {
    tenpai = 1
    reasons.push('リーチしている')
  } else {
    const calls = p.melds.filter((m) => m.type !== 'ankan').length
    // 副露の数：1つ 0.15、2つ 0.35、3つ 0.65、4つ 0.95
    tenpai += [0.03, 0.15, 0.35, 0.65, 0.95][Math.min(4, calls)]
    if (calls) reasons.push(`${calls}副露している`)
    // 巡目：中盤以降はテンパイが増える
    if (turns >= 7) tenpai += Math.min(0.25, (turns - 6) * 0.03)
    if (turns >= 10) reasons.push(`${turns}巡目の終盤`)
    // ツモ切りが続いている（手が止まっている＝テンパイ・イーシャンテンが多い）
    let streak = 0
    for (let i = p.discards.length - 1; i >= 0 && p.discards[i].tsumogiri; i--) streak++
    if (streak >= 3 && turns >= 6) {
      tenpai += 0.12
      reasons.push(`ツモ切りが${streak}回続いている`)
    }
    // 直前の手出し（中張牌）：手が動いた
    const last = p.discards[p.discards.length - 1]
    if (last && !last.tsumogiri && !isYaochu(kindOf(last.tile)) && turns >= 8) {
      tenpai += 0.08
      reasons.push(`直前に${kindLabel(kindOf(last.tile))}を手出しした`)
    }
    // 鳴いた直後の打牌が中張牌（形が決まっている）
    if (calls >= 2) {
      const mids = p.discards.slice(-3).filter((d) => !d.tsumogiri && !isYaochu(kindOf(d.tile))).length
      if (mids >= 2) tenpai += 0.08
    }
    // 門前で終盤：ダマテンの可能性
    if (!isOpen(p) && turns >= 12) {
      tenpai += 0.1
      reasons.push('門前のまま終盤（ダマテンの可能性）')
    }
    tenpai = Math.min(0.95, tenpai)
  }
  // 打点の推定
  const doras = doraIndicators(s).map((t) => doraFromIndicator(kindOf(t)))
  const meldKinds = p.melds.flatMap((m) => m.tiles.map(kindOf))
  const doraInMelds = meldKinds.filter((k) => doras.includes(k)).length + p.melds.flatMap((m) => m.tiles).filter((t) => s.redTiles.includes(t)).length
  if (doraInMelds) {
    value += 0.25 * doraInMelds
    yakuHints.push(`副露にドラ${doraInMelds}枚`)
  }
  for (const m of p.melds) {
    const k = kindOf(m.tiles[0])
    if (m.type !== 'chi' && isHonor(k) && isYakuhai(s, seat, k)) yakuHints.push(`役牌（${kindLabel(k)}）`)
  }
  const suits = new Set(meldKinds.filter((k) => !isHonor(k)).map(suitOf))
  if (p.melds.length >= 2 && suits.size === 1) {
    // 河にその色がほとんど出ていなければ染め手
    const [suit] = [...suits]
    const same = p.discards.filter((d) => !isHonor(kindOf(d.tile)) && suitOf(kindOf(d.tile)) === suit).length
    if (same <= 1) {
      value += 0.35
      yakuHints.push(`${['萬子', '筒子', '索子'][suit]}の染め手（ホンイツ・チンイツ）の可能性`)
    }
  }
  if (p.melds.length >= 2 && p.melds.every((m) => m.type !== 'chi')) {
    value += 0.2
    yakuHints.push('対々和の可能性')
  }
  if (p.melds.length >= 1 && meldKinds.every((k) => !isYaochu(k))) yakuHints.push('タンヤオの可能性')
  if (seat === s.dealer) {
    value += 0.25
    reasons.push('親（和了ると1.5倍）')
  }
  if (p.riichi) value += 0.2
  return { seat, tenpai, value: Math.min(1, value), yakuHints, reasons }
}

/** 序盤（6巡目まで）に切られた、その牌の外側の牌か（例：序盤の5 → 1・2・8・9 は少し通りやすい）。参考情報 */
export function earlyOutside(s: GameState, target: number, k: Kind): boolean {
  if (isHonor(k)) return false
  const early = s.players[target].discards.slice(0, 6).map((d) => kindOf(d.tile))
  const n = numOf(k)
  return early.some((e) => !isHonor(e) && suitOf(e) === suitOf(k) && ((numOf(e) >= 4 && n < numOf(e) - 2) || (numOf(e) <= 6 && n > numOf(e) + 2)))
}
