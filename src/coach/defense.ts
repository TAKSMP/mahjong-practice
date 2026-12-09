// 守備の分析（現物・スジ・壁・ワンチャンス・字牌）。自分に見える情報だけを使う。
// 「確定」は現物（ロン放銃なし）と、成立しない待ちの否定だけ。安全度の順位づけは経験則として扱う。

import { isHonor, numOf, suitOf, type Kind } from '../engine/tiles'
import type { CoachView, ViewPlayer } from './view'

/** リーチ宣言牌の通し番号（リーチしていなければ null） */
export function riichiSeq(p: ViewPlayer): number | null {
  const d = p.discards.find((x) => x.riichi)
  return d ? d.seq : null
}

/** その相手に対する現物（ロンされない牌の種類） */
export function genbutsuKinds(v: CoachView, seat: number): Set<Kind> {
  const p = v.players[seat]
  const set = new Set<Kind>(p.discards.map((d) => d.kind))
  const rs = riichiSeq(p)
  if (rs !== null) {
    // リーチ後に他家が切って、ロンされなかった牌
    for (const q of v.players) if (q.seat !== seat) for (const d of q.discards) if (d.seq > rs) set.add(d.kind)
  }
  return set
}

/** リーチ後に他家から通った牌（現物の理由の説明用） */
export function passedAfterRiichi(v: CoachView, seat: number): Set<Kind> {
  const rs = riichiSeq(v.players[seat])
  const out = new Set<Kind>()
  if (rs === null) return out
  for (const q of v.players) if (q.seat !== seat) for (const d of q.discards) if (d.seq > rs) out.add(d.kind)
  return out
}

export type SujiState = '現物' | '字牌' | '両スジ' | '片スジ' | 'スジ' | '無スジ' | '両無スジ'

/** 数牌 k が、その相手の両面待ちに当たりうる方向（上側：k+1,k+2 の両面 / 下側：k-2,k-1 の両面） */
export function ryanmenDirs(k: Kind): { up: boolean; down: boolean } {
  const n = numOf(k)
  return { up: n <= 6, down: n >= 4 }
}

/**
 * スジの判定（両面待ちだけを否定する）。
 * 上側の両面（k+1,k+2）は k+3 が現物なら否定、下側（k-2,k-1）は k-3 が現物なら否定。
 */
export function sujiState(k: Kind, g: Set<Kind>): { state: SujiState; upDenied: boolean; downDenied: boolean } {
  if (isHonor(k)) return { state: '字牌', upDenied: false, downDenied: false }
  if (g.has(k)) return { state: '現物', upDenied: true, downDenied: true }
  const d = ryanmenDirs(k)
  const upDenied = !d.up || g.has(k + 3)
  const downDenied = !d.down || g.has(k - 3)
  const two = d.up && d.down
  if (upDenied && downDenied) return { state: two ? '両スジ' : 'スジ', upDenied, downDenied }
  if (upDenied || downDenied) return { state: two ? '片スジ' : '無スジ', upDenied, downDenied }
  return { state: two ? '両無スジ' : '無スジ', upDenied, downDenied }
}

/** 4枚見えている牌（壁） */
export const wallKinds = (v: CoachView) => v.visible.map((n, k) => (n >= 4 ? k : -1)).filter((k) => k >= 0)

/**
 * 壁による否定：k を含む順子の待ち（両面・嵌張・辺張）のうち、残り2枚のどちらかが4枚見えている形は成立しない。
 * 返り値：成立しうる順子形の数／全体、ワンチャンス（必要な牌が3枚見え）かどうか
 */
export function sequenceChance(v: CoachView, k: Kind): { possible: number; total: number; noChance: boolean; oneChance: boolean; blockedBy: Kind[] } {
  if (isHonor(k)) return { possible: 0, total: 0, noChance: false, oneChance: false, blockedBy: [] }
  const s = suitOf(k)
  const n = numOf(k)
  let possible = 0
  let total = 0
  let one = false
  const blockedBy = new Set<Kind>()
  for (const start of [n - 2, n - 1, n]) {
    if (start < 1 || start + 2 > 9) continue
    const others = [start, start + 1, start + 2].filter((x) => x !== n).map((x) => s * 9 + x - 1)
    total++
    const blocked = others.filter((o) => v.visible[o] >= 4)
    if (blocked.length) blocked.forEach((b) => blockedBy.add(b))
    else {
      possible++
      if (others.some((o) => v.visible[o] === 3)) one = true
    }
  }
  return { possible, total, noChance: total > 0 && possible === 0, oneChance: possible > 0 && one, blockedBy: [...blockedBy] }
}

/** 字牌の見えている枚数（自分の手を含む） */
export const honorSeen = (v: CoachView, k: Kind) => v.visible[k]

/** 攻撃している相手：リーチ者（確定）と、2副露以上（警戒の目安） */
export function threats(v: CoachView): { riichi: number[]; melded: number[] } {
  return {
    riichi: v.players.filter((p) => p.seat !== 0 && p.riichi).map((p) => p.seat),
    melded: v.players.filter((p) => p.seat !== 0 && !p.riichi && p.melds.length >= 2).map((p) => p.seat),
  }
}

/** 相対的な安全度の目安（大きいほど安全）。経験則の並べ替え用で、確率ではない */
export function safetyScore(v: CoachView, k: Kind, seat: number): number {
  const g = genbutsuKinds(v, seat)
  if (g.has(k)) return 100
  if (isHonor(k)) {
    const seen = honorSeen(v, k)
    return seen >= 3 ? 80 : seen === 2 ? 60 : seen === 1 ? 45 : 30
  }
  const st = sujiState(k, g)
  const ch = sequenceChance(v, k)
  let sc = st.state === 'スジ' || st.state === '両スジ' ? 55 : st.state === '片スジ' ? 35 : st.state === '無スジ' ? 25 : 15
  if (ch.noChance) sc += 20
  else if (ch.oneChance) sc += 8
  const n = numOf(k)
  if (n === 1 || n === 9) sc += 5
  if (v.doraKinds.includes(k)) sc -= 10
  return sc
}

export const SEAT_NAME = ['あなた', '下家', '対面', '上家']
