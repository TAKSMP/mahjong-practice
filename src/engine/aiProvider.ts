// AIProvider：CPU の判断エンジンを差し替えるための仕組み（Phase 6）。
// ・既定は今のルールベースAI（'rule'）。外部の学習済みモデルを入れる場合も、ルールベースAIを必ずフォールバックに残す
// ・外部エンジンには GameState を渡さず、その席から見える情報だけの Observation を渡す（相手の手牌・山は渡さない）
// ・外部エンジンの答えが無い・遅い・ルール上できない行動なら、ルールベースAIの判断を使う

import { cpuCallAction, cpuTurnAction, type CpuLevel } from './ai'
import { canDiscard, doraIndicators, getTurnOptions, liveRemaining, type CallAction, type CallOptions, type GameState, type TurnAction } from './game'
import { kindOf, type Kind, type Tile } from './tiles'

/** mjai 形式の牌の表記（1m〜9m・1p〜9p・1s〜9s・E S W N P F C、赤5は 5mr など） */
export function mjaiTile(s: GameState, t: Tile): string {
  const k = kindOf(t)
  if (k >= 27) return ['E', 'S', 'W', 'N', 'P', 'F', 'C'][k - 27]
  const suit = ['m', 'p', 's'][Math.floor(k / 9)]
  return `${(k % 9) + 1}${suit}${s.redTiles.includes(t) ? 'r' : ''}`
}

/** その席から見える情報だけをまとめた局面（外部エンジンに渡す形） */
export interface Observation {
  seat: number
  /** 場風（0＝東）・局（0〜3）・本場・供託・親の席 */
  roundWind: number
  kyoku: number
  honba: number
  riichiSticks: number
  dealer: number
  scores: number[]
  doraIndicators: string[]
  /** 山の残り（ツモれる枚数） */
  wallRemaining: number
  /** 自分の手牌（ツモ牌を含む）・ツモ牌 */
  hand: string[]
  drawn: string | null
  /** 全員の河・副露・リーチ（公開情報） */
  players: { discards: { tile: string; tsumogiri: boolean; riichi: boolean; called: boolean }[]; melds: { type: string; tiles: string[] }[]; riichi: boolean }[]
}

export function observe(s: GameState, seat: number): Observation {
  const me = s.players[seat]
  return {
    seat,
    roundWind: s.roundWind,
    kyoku: (s.dealer - s.startDealer + 4) % 4,
    honba: s.honba,
    riichiSticks: s.riichiSticks,
    dealer: s.dealer,
    scores: s.players.map((p) => p.score),
    doraIndicators: doraIndicators(s).map((t) => mjaiTile(s, t)),
    wallRemaining: liveRemaining(s),
    hand: me.hand.map((t) => mjaiTile(s, t)),
    drawn: me.drawn === null ? null : mjaiTile(s, me.drawn),
    players: s.players.map((p) => ({
      discards: p.discards.map((d) => ({ tile: mjaiTile(s, d.tile), tsumogiri: d.tsumogiri, riichi: d.riichi, called: d.calledBy !== null })),
      melds: p.melds.map((m) => ({ type: m.type, tiles: m.tiles.map((t) => mjaiTile(s, t)) })),
      riichi: p.riichi,
    })),
  }
}

/** 外部エンジンが返す行動（牌は mjai 表記） */
export type ProviderTurn = { type: 'discard'; tile: string; riichi?: boolean } | { type: 'tsumo' } | { type: 'ankan' | 'kakan'; tile: string } | { type: 'kyuushu' }
export type ProviderCall = { type: 'pass' | 'ron' | 'minkan' } | { type: 'pon' | 'chi'; tiles: string[] }

export interface AIProvider {
  id: string
  name: string
  /** 判断できる状態か（モデルの読み込みが終わったか）。false ならルールベースAIを使う */
  ready(): boolean
  /** 自分の手番の行動。答えられないときは null */
  turn?(o: Observation, level: CpuLevel): ProviderTurn | null
  /** 他家の打牌への応答。答えられないときは null */
  call?(o: Observation, tile: string, level: CpuLevel): ProviderCall | null
}

const RULE: AIProvider = { id: 'rule', name: 'ルールベースAI（標準）', ready: () => true }
const providers = new Map<string, AIProvider>([[RULE.id, RULE]])
let active = RULE.id

export function registerProvider(p: AIProvider) {
  providers.set(p.id, p)
}
export function setActiveProvider(id: string): boolean {
  if (!providers.has(id)) return false
  active = id
  return true
}
export const activeProviderId = () => active
export const listProviders = () => [...providers.values()].map((p) => ({ id: p.id, name: p.name, ready: p.ready() }))

/** 手牌の中から、mjai 表記の牌に当たる牌を探す（赤の区別つき） */
function findTile(s: GameState, hand: Tile[], name: string): Tile | null {
  return hand.find((t) => mjaiTile(s, t) === name) ?? null
}

/** 外部エンジンの答えを、ルール上できる行動に直す。できなければ null */
export function toTurnAction(s: GameState, seat: number, a: ProviderTurn | null): TurnAction | null {
  if (!a) return null
  const p = s.players[seat]
  const opts = getTurnOptions(s, seat)
  switch (a.type) {
    case 'tsumo':
      return opts.tsumo ? { type: 'tsumo' } : null
    case 'kyuushu':
      return opts.kyuushu ? { type: 'kyuushu' } : null
    case 'ankan':
    case 'kakan': {
      const t = findTile(s, p.hand, a.tile)
      if (t === null) return null
      const k: Kind = kindOf(t)
      return (a.type === 'ankan' ? opts.ankan : opts.kakan).includes(k) ? { type: a.type, kind: k } : null
    }
    case 'discard': {
      const t = findTile(s, p.hand, a.tile)
      if (t === null || !canDiscard(s, seat, t)) return null
      if (a.riichi && !opts.riichiTiles.some((x) => kindOf(x) === kindOf(t))) return null
      return { type: 'discard', tile: t, riichi: !!a.riichi }
    }
  }
}

export function toCallAction(s: GameState, opts: CallOptions, a: ProviderCall | null): CallAction | null {
  if (!a) return null
  if (a.type === 'pass') return { type: 'pass' }
  if (a.type === 'ron') return opts.ron ? { type: 'ron' } : null
  if (a.type === 'minkan') return opts.minkan ? { type: 'minkan' } : null
  const list = a.type === 'pon' ? opts.pon : opts.chi
  const want = [...(a as { tiles: string[] }).tiles].sort().join(',')
  const hit = list.find((ts) => ts.map((t) => mjaiTile(s, t)).sort().join(',') === want)
  return hit ? { type: a.type, tiles: hit } : null
}

/** CPU の手番の判断：外部エンジン（使える場合）→ だめならルールベースAI */
export function decideTurn(s: GameState, seat: number, level: CpuLevel): { action: TurnAction; provider: string } {
  const p = providers.get(active)
  if (p && p.id !== 'rule' && p.ready() && p.turn) {
    try {
      const a = toTurnAction(s, seat, p.turn(observe(s, seat), level))
      if (a) return { action: a, provider: p.id }
    } catch {
      /* 外部エンジンの失敗は、ルールベースAIで続ける */
    }
  }
  return { action: cpuTurnAction(s, seat, level), provider: 'rule' }
}

/** 他家の打牌への応答：外部エンジン（使える場合）→ だめならルールベースAI */
export function decideCall(s: GameState, seat: number, opts: CallOptions, level: CpuLevel): CallAction {
  const p = providers.get(active)
  const ph = s.phase
  if (p && p.id !== 'rule' && p.ready() && p.call && ph.type === 'response') {
    try {
      const a = toCallAction(s, opts, p.call(observe(s, seat), mjaiTile(s, ph.tile), level))
      if (a) return a
    } catch {
      /* 同上 */
    }
  }
  return cpuCallAction(s, seat, opts, level)
}
