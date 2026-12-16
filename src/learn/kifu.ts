// 牌譜：対局の全操作を記録し、あとから1手ずつ再現する。
// 局の開始時の状態（山を含む）と、操作の列（短い文字列）だけを持ち、再生はエンジンで同じ操作をやり直して作る。
// 直近 10 対局だけ保存する（1対局 およそ 20〜40KB）。

import { applyTurnAction, cloneState, drawTile, respond, type CallAction, type GameState, type TurnAction } from '../engine/game'

export interface KifuRound {
  /** 局の開始時（配牌直後）の状態 */
  start: GameState
  /** 操作の列（d=ツモ、D/R=打牌/リーチ打牌、T=ツモ和了、A/K=暗槓/加槓、Q=九種九牌、「席+p/r/P/C/M」=鳴きの応答） */
  ops: string[]
}

export interface Kifu {
  /** レポートの ID（終局後に付ける） */
  id: string
  date: number
  rounds: KifuRound[]
}

/** 対局中の記録 */
export interface LiveKifu {
  rounds: KifuRound[]
}

const startOf = (s: GameState): GameState => {
  const c = cloneState(s)
  c.event = null
  return c
}

/** 局の開始直後（まだ誰もツモっていない）か */
export function atRoundStart(s: GameState): boolean {
  return s.phase.type === 'draw' && s.players.every((p) => p.discards.length === 0 && p.melds.length === 0 && p.drawn === null)
}

/** 対局画面を開いたときの記録：保存中の記録が今の局と続いていれば引き継ぐ */
export function resumeLive(s: GameState, saved: LiveKifu | null): LiveKifu {
  const last = saved?.rounds[saved.rounds.length - 1]
  if (saved && last && last.start.roundNo === s.roundNo && last.start.wall.join() === s.wall.join()) {
    // 保存中の記録を再生して、今の状態と一致するところまでの操作を残す（一致しなければ、この局は途中から記録しない）
    const k = matchPrefix(last, s)
    if (k >= 0) {
      last.ops.length = k
      return saved
    }
    return { rounds: saved.rounds.slice(0, -1) }
  }
  if (saved && saved.rounds.length && atRoundStart(s) && s.roundNo === saved.rounds[saved.rounds.length - 1].start.roundNo + 1) {
    return { rounds: [...saved.rounds, { start: startOf(s), ops: [] }] }
  }
  return { rounds: atRoundStart(s) ? [{ start: startOf(s), ops: [] }] : [] }
}

/** エンジンから操作を受け取って記録する */
export function recordOp(live: LiveKifu, s: GameState, op: string) {
  if (op === 'S') {
    live.rounds.push({ start: startOf(s), ops: [] })
    return
  }
  const r = live.rounds[live.rounds.length - 1]
  if (r && r.start.roundNo === s.roundNo) r.ops.push(op)
}

/** 「待った」用：今の記録の長さ */
export const liveMark = (live: LiveKifu) => ({ n: live.rounds.length, ops: live.rounds[live.rounds.length - 1]?.ops.length ?? 0 })
export function rewindLive(live: LiveKifu, m: { n: number; ops: number }) {
  live.rounds.length = Math.min(live.rounds.length, m.n)
  const r = live.rounds[live.rounds.length - 1]
  if (r) r.ops.length = Math.min(r.ops.length, m.ops)
}

const sig = (s: GameState) => JSON.stringify([s.drawIndex, s.turn, s.phase.type, s.players.map((p) => [p.hand, p.discards.length, p.melds.length, p.riichi])])

/** 記録の操作をいくつ再生すると今の状態になるか（見つからなければ -1） */
function matchPrefix(r: KifuRound, now: GameState): number {
  const target = sig(now)
  const s = cloneState(r.start)
  if (sig(s) === target) return 0
  for (let i = 0; i < r.ops.length; i++) {
    if (!applyOp(s, r.ops[i])) return -1
    if (sig(s) === target) return i + 1
  }
  return -1
}

function applyOp(s: GameState, op: string): boolean {
  const d = decodeOp(op)
  try {
    if (d.kind === 'draw') drawTile(s)
    else if (d.kind === 'turn') applyTurnAction(s, d.a)
    else respond(s, d.seat, d.a)
    return true
  } catch {
    return false
  }
}

// ---------- 再生 ----------
export function decodeOp(op: string): { kind: 'draw' } | { kind: 'turn'; a: TurnAction } | { kind: 'call'; seat: number; a: CallAction } {
  const c = op[0]
  const num = () => Number(op.slice(1))
  switch (c) {
    case 'd':
      return { kind: 'draw' }
    case 'D':
      return { kind: 'turn', a: { type: 'discard', tile: num() } }
    case 'R':
      return { kind: 'turn', a: { type: 'discard', tile: num(), riichi: true } }
    case 'T':
      return { kind: 'turn', a: { type: 'tsumo' } }
    case 'A':
      return { kind: 'turn', a: { type: 'ankan', kind: num() } }
    case 'K':
      return { kind: 'turn', a: { type: 'kakan', kind: num() } }
    case 'Q':
      return { kind: 'turn', a: { type: 'kyuushu' } }
  }
  const seat = Number(c)
  const t = op[1]
  const tiles = () => op.slice(2).split('.').map(Number)
  const a: CallAction =
    t === 'r' ? { type: 'ron' } : t === 'P' ? { type: 'pon', tiles: tiles() } : t === 'C' ? { type: 'chi', tiles: tiles() } : t === 'M' ? { type: 'minkan' } : { type: 'pass' }
  return { kind: 'call', seat, a }
}

export interface Frame {
  s: GameState
  /** この局面に至った操作（最初の局面は null） */
  op: string | null
  /** 操作した席 */
  seat: number
}

/** 1局を再生して、各操作のあとの局面を返す（見送りだけの応答は局面が変わらないので、次の操作とまとめる） */
export function replayRound(r: KifuRound): Frame[] {
  const s = cloneState(r.start)
  const frames: Frame[] = [{ s: cloneState(s), op: null, seat: s.dealer }]
  for (const op of r.ops) {
    const d = decodeOp(op)
    const seat = d.kind === 'call' ? d.seat : s.turn
    if (!applyOp(s, op)) break
    if (d.kind === 'call' && d.a.type === 'pass' && s.phase.type === 'response') continue
    frames.push({ s: cloneState(s), op, seat })
  }
  return frames
}

// ---------- 保存 ----------
const KEY = 'mj-practice:kifu'
const LIVE_KEY = 'mj-practice:kifu-live'
export const KIFU_MAX = 10

function loadAll(): Kifu[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && Array.isArray(x.rounds)) : []
  } catch {
    return []
  }
}

export function saveKifu(k: Kifu) {
  if (!k.rounds.length) return
  let list = [k, ...loadAll().filter((x) => x.id !== k.id)].slice(0, KIFU_MAX)
  // 容量が足りないときは古い牌譜から消す
  while (list.length) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list))
      return
    } catch {
      list = list.slice(0, -1)
    }
  }
}

export const loadKifu = (id: string): Kifu | null => loadAll().find((x) => x.id === id) ?? null
export const kifuIds = (): Set<string> => new Set(loadAll().map((x) => x.id))

export function saveLive(live: LiveKifu | null) {
  try {
    if (live) localStorage.setItem(LIVE_KEY, JSON.stringify(live))
    else localStorage.removeItem(LIVE_KEY)
  } catch {
    /* 保存できなくても遊べるようにする */
  }
}
export function loadLive(): LiveKifu | null {
  try {
    const v = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null')
    return v && Array.isArray(v.rounds) ? v : null
  } catch {
    return null
  }
}
