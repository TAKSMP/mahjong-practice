// LearningAdvisor：あなた（席0）の視点で、共通AIが今の局面をどう評価しているかを組み立てる。
// CPU と同じ評価エンジン（evaluateDiscards・decidePushFold・readOpponent）を使う。
// 使うのはあなたの手牌と公開情報だけ（CPU の手牌や、CPU 視点の評価は使わない＝待ちが漏れない）。

import { cpuTurnAction } from '../engine/ai'
import { evaluateDiscards, type DiscardEval } from '../engine/analysis'
import { PROFILES, profileById, type CpuProfile, type StyleParams } from '../engine/cpuProfiles'
import { displayName, type GameState } from '../engine/game'
import { readOpponent, type OpponentRead } from '../engine/opponent'
import { decidePushFold, roughPoints, type Strategy } from '../engine/pushFold'
import { threats } from '../engine/safety'
import { kindLabel, kindOf, type Kind } from '../engine/tiles'

export interface Candidate {
  rank: number
  kind: Kind
  tile: number
  shanten: number
  ukeireKinds: number
  ukeire: number
  /** 良形テンパイのなりやすさ（イーシャンテンのとき）：良・普通・愚形が多い */
  shape: string | null
  points: number
  safety: string
  safetyWhy: string | null
  /** 総合評価（最善＝100 の相対値。確率ではない） */
  score: number
  /** 最善と同じくらい（差が小さい）＝無理に1つを正解にしない */
  tie: boolean
  reason: string
}

export interface ThreatView {
  seat: number
  name: string
  level: '高' | '中' | '低'
  riichi: boolean
  reasons: string[]
  yakuHints: string[]
}

export interface ModelPick {
  id: string
  name: string
  kind: Kind
  /** その雀風で特に強い傾向（平均から離れている係数） */
  leaning: string
}

export interface Monitor {
  shanten: number
  handValue: number
  attack: number
  defense: number
  strategy: Strategy
  why: string[]
  threats: ThreatView[]
  candidates: Candidate[]
  models: ModelPick[]
  cautions: string[]
}

const SHAPE = (r: number | null | undefined) => (r == null ? null : r >= 0.85 ? '良形になりやすい' : r >= 0.4 ? '良形・愚形が半々' : '愚形が残りやすい')

const PARAM_JP: Partial<Record<keyof StyleParams, string>> = {
  openCall: '鳴き',
  earlyYakuhaiCall: '役牌の1鳴き',
  distantCall: '遠鳴き',
  riichi: 'リーチ',
  dama: 'ダマ',
  riskTolerance: '押し',
  shantenBack: 'シャンテン戻し',
  sevenPairsBias: '七対子',
  handValue: '打点',
}

function leaning(p: CpuProfile): string {
  const keys = Object.keys(PARAM_JP) as (keyof StyleParams)[]
  const dev = keys.map((k) => ({ k, d: p.params[k] - 1 })).filter((x) => Math.abs(x.d) >= 0.08).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
  if (!dev.length) return '平均的'
  return dev
    .slice(0, 2)
    .map((x) => `${PARAM_JP[x.k]}${x.d > 0 ? '多め' : '少なめ'}`)
    .join('・')
}

/** 同じ局面で、ある雀風の AI ならどの牌を切るか（席0にそのモデルを仮に置いて判断させる。局面は変えない） */
export function modelChoice(s: GameState, profileId: string): Kind | null {
  const p = s.players[0]
  const saved = p.cpu
  try {
    p.cpu = { profileId, level: 'strong', name: '', icon: '', color: '', pro: profileId !== 'standard' }
    const a = cpuTurnAction(s, 0, 'strong')
    return a.type === 'discard' ? kindOf(a.tile) : null
  } catch {
    return null
  } finally {
    p.cpu = saved
  }
}

function threatLevel(r: OpponentRead): ThreatView['level'] {
  const v = r.tenpai * (1 + r.value)
  return v >= 0.9 ? '高' : v >= 0.45 ? '中' : '低'
}

export function buildMonitor(s: GameState, featured: string[] = ['kobayashi_go', 'kurosawa_saki', 'sasaki_hisato']): Monitor | null {
  if (s.phase.type !== 'action' || s.turn !== 0) return null
  const me = s.players[0]
  const evals = evaluateDiscards(s, 0, true, 'auto', 1)
  if (!evals.length) return null
  const all = threats(s, 0)
  const riichiTh = all.filter((t) => t.reason === 'riichi')
  const pf = decidePushFold(s, 0, evals, riichiTh)
  const best = pf.scores[0]
  const maxT = best.total
  const minT = Math.min(...pf.scores.map((x) => x.total))
  const norm = (t: number) => (maxT === minT ? 100 : Math.round(((t - minT) / (maxT - minT)) * 100))
  const seen = new Set<Kind>()
  const candidates: Candidate[] = []
  for (const sc of pf.scores) {
    if (seen.has(sc.e.kind) || sc.e.forbidden) continue
    seen.add(sc.e.kind)
    const e: DiscardEval = sc.e
    const sc100 = norm(sc.total)
    const tie = candidates.length > 0 && sc100 >= 95
    let reason: string
    if (riichiTh.length && sc.dealIn < best.dealIn - 0.005) reason = '放銃の危険が小さい'
    else if (e.shanten > best.e.shanten) reason = 'シャンテン数は戻るが、安全を優先'
    else if (e.ukeireTotal >= best.e.ukeireTotal && e.shanten === best.e.shanten) reason = '受け入れが最も広い'
    else if (e.isDora || e.isRed) reason = 'ドラを使い切る形'
    else reason = candidates.length === 0 ? '総合評価が最も高い' : '次点（形・打点のバランス）'
    candidates.push({
      rank: candidates.length + 1,
      kind: e.kind,
      tile: e.tile,
      shanten: e.shanten,
      ukeireKinds: e.ukeire.length,
      ukeire: e.ukeireTotal,
      shape: e.shanten === 1 ? SHAPE(e.quality?.goodTenpaiRate) : e.shanten === 0 ? (e.waits.length >= 2 ? '良形の待ち' : '愚形の待ち') : null,
      points: e.shanten === 0 && sc.points > 0 ? Math.round(sc.points / 100) * 100 : roughPoints(s, 0, e),
      safety: riichiTh.length || all.length ? e.danger.label : '—',
      safetyWhy: e.danger.reasons.length ? e.danger.reasons[e.danger.reasons.length - 1] : null,
      score: sc100,
      tie,
      reason,
    })
    if (candidates.length >= 3) break
  }
  // 相手ごとの脅威（上家・対面・下家の順）
  const tv: ThreatView[] = [3, 2, 1].map((seat) => {
    const r = readOpponent(s, seat)
    return { seat, name: displayName(s, seat), level: threatLevel(r), riichi: s.players[seat].riichi, reasons: r.reasons, yakuHints: r.yakuHints }
  })
  // 雀風別の比較：標準AI・卓にいるプロ雀士モデル・代表的なモデル
  const ids: string[] = ['standard']
  for (const seat of [1, 2, 3]) {
    const id = s.players[seat].cpu?.profileId
    if (id && id !== 'standard' && !ids.includes(id)) ids.push(id)
  }
  for (const id of featured) if (ids.length < 6 && !ids.includes(id)) ids.push(id)
  const models: ModelPick[] = []
  for (const id of ids) {
    const k = modelChoice(s, id)
    const p = profileById(id)
    if (k !== null) models.push({ id, name: p.realName, kind: k, leaning: id === 'standard' ? '全係数 1.0（基準）' : leaning(p) })
  }
  const cautions: string[] = []
  if (me.furitenRiichi || me.furitenTemp) cautions.push('フリテン中です（ロンできません）')
  if (riichiTh.length && best.dealIn > 0.02) cautions.push(`推奨牌も${candidates[0]?.safety ?? ''}です。押すなら、この先の危険牌の枚数も考えましょう`)
  const hot = tv.filter((t) => t.level === '高' && !t.riichi)
  if (hot.length) cautions.push(`${hot.map((t) => t.name).join('・')}は鳴き・巡目からテンパイが近そうです（リーチなし）`)
  return {
    shanten: Math.min(...evals.map((e) => e.shanten)),
    handValue: candidates[0]?.points ?? 0,
    attack: Math.round(best.win * best.points),
    defense: Math.round(best.dealIn * best.loss),
    strategy: pf.strategy,
    why: pf.why,
    threats: tv,
    candidates,
    models,
    cautions,
  }
}

export const MODEL_DISCLAIMER = '雀風別の打牌は、このアプリのAIモデル（牌譜の傾向で較正した係数）による評価で、本人が実際に選ぶ打牌の予測ではありません。'
export const kindName = (k: Kind) => kindLabel(k)
export { PROFILES }
