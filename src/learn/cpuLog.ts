// CPU の思考ログ：対局中に CPU が「なぜその行動を取ったか」（テレパシーと同じ心の声）を記録し、
// 終局後の AI分析レポートで読めるようにする。対局中には表示しない（相手の手牌・考えは漏らさない）。

import { displayName, roundLabel, type GameState, type TurnAction } from '../engine/game'
import type { Thought } from '../engine/telepathy'
import { kindLabel, kindOf } from '../engine/tiles'

export interface CpuLogEntry {
  /** 「東1局」など */
  r: string
  seat: number
  name: string
  /** その CPU の何打目か（1始まり） */
  turn: number
  /** 行動の要約（「打 5萬」「リーチ 打 5萬」「ツモ和了」など） */
  act: string
  /** 行動の前の手牌（牌の種類、並べ替え済み） */
  hand: number[]
  lines: string[]
}

export function actText(a: TurnAction): string {
  switch (a.type) {
    case 'discard':
      return `${a.riichi ? 'リーチ ' : ''}打 ${kindLabel(kindOf(a.tile))}`
    case 'tsumo':
      return 'ツモ和了'
    case 'ankan':
      return `暗槓 ${kindLabel(a.kind)}`
    case 'kakan':
      return `加槓 ${kindLabel(a.kind)}`
    case 'kyuushu':
      return '九種九牌'
  }
}

/** 行動を実行する「前」の状態で呼ぶ */
export function toLogEntry(s: GameState, th: Thought): CpuLogEntry {
  const p = s.players[th.seat]
  return {
    r: roundLabel(s),
    seat: th.seat,
    name: displayName(s, th.seat),
    turn: p.discards.length + 1,
    act: actText(th.action),
    hand: p.hand.map(kindOf).sort((a, b) => a - b),
    lines: th.lines.slice(0, 8),
  }
}

// ---- 保存（直近の3対局だけ。1対局で数百件になるため、レポートとは別に持つ） ----
const KEY = 'mj-practice:cpu-logs'
const MAX_GAMES = 3

type Store = { id: string; entries: CpuLogEntry[] }[]

function load(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && Array.isArray(x.entries)) : []
  } catch {
    return []
  }
}

export function saveCpuLog(reportId: string, entries: CpuLogEntry[]) {
  if (!entries.length) return
  const list = [{ id: reportId, entries }, ...load().filter((x) => x.id !== reportId)].slice(0, MAX_GAMES)
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // 容量が足りないときは、最新の対局だけ残す
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, 1)))
    } catch {
      /* 保存できなくても遊べるようにする */
    }
  }
}

export function loadCpuLog(reportId: string): CpuLogEntry[] | null {
  return load().find((x) => x.id === reportId)?.entries ?? null
}
