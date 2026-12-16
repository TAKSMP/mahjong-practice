// StatisticsManager：このアプリで打った対局の、CPUごと（モデル・強さ別）とあなたの成績を貯める。
// 指標の分母をそろえる：順位の割合＝対局数、和了・放銃・副露・リーチ率＝局数、平均打点＝和了回数／放銃回数。
// 本人（プロ雀士）の成績ではなく、このアプリのCPUモデルの成績。

import { isOpen, ranking, type GameState } from '../engine/game'

export interface StatRec {
  games: number
  ranks: [number, number, number, number]
  rounds: number
  wins: number
  winPts: number
  dealIns: number
  dealPts: number
  riichi: number
  open: number
}
export interface CpuStatsStore {
  version: 1
  models: Record<string, StatRec>
  player: StatRec
}

const KEY = 'mj-practice:cpu-stats'
const empty = (): StatRec => ({ games: 0, ranks: [0, 0, 0, 0], rounds: 0, wins: 0, winPts: 0, dealIns: 0, dealPts: 0, riichi: 0, open: 0 })

export function loadCpuStats(): CpuStatsStore {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && v.version === 1 && v.models && v.player) return v
  } catch {
    /* 壊れていたら作り直す */
  }
  return { version: 1, models: {}, player: empty() }
}
function save(s: CpuStatsStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* noop */
  }
}

/** モデルの集計キー（標準AIは強さ別に分ける） */
export function statKey(s: GameState, seat: number): string | null {
  const c = s.players[seat].cpu
  if (!c) return null
  return c.profileId === 'standard' ? `standard:${c.level}` : c.profileId
}

function recOf(store: CpuStatsStore, s: GameState, seat: number): StatRec | null {
  if (seat === 0) return store.player
  const k = statKey(s, seat)
  if (!k) return null
  return (store.models[k] ??= empty())
}

/** 1局が終わったとき（局ごとの指標） */
export function recordRound(s: GameState) {
  const res = s.roundResult
  if (!res) return
  const store = loadCpuStats()
  for (let seat = 0; seat < 4; seat++) {
    const r = recOf(store, s, seat)
    if (!r) continue
    const p = s.players[seat]
    r.rounds++
    if (p.riichi) r.riichi++
    if (isOpen(p)) r.open++
    for (const w of res.wins) {
      if (w.winner === seat) {
        r.wins++
        r.winPts += Math.max(0, res.scoreDelta[seat])
      }
      if (w.from === seat) {
        r.dealIns++
        r.dealPts += Math.max(0, -res.scoreDelta[seat])
      }
    }
  }
  save(store)
}

/** 対局が終わったとき（順位） */
export function recordGame(s: GameState) {
  const store = loadCpuStats()
  const order = s.final?.order ?? ranking(s)
  for (let seat = 0; seat < 4; seat++) {
    const r = recOf(store, s, seat)
    if (!r) continue
    r.games++
    r.ranks[order.indexOf(seat)]++
  }
  save(store)
}

export function resetCpuStats() {
  save({ version: 1, models: {}, player: empty() })
}

export interface StatRow {
  avgRank: number | null
  rankPct: number[]
  winPct: number | null
  dealPct: number | null
  openPct: number | null
  riichiPct: number | null
  avgWin: number | null
  avgDeal: number | null
  /** 対局数が少なく、数字がまだ安定しない */
  unstable: boolean
}
const pct = (a: number, b: number) => (b ? (a / b) * 100 : null)
export function summarizeRec(r: StatRec): StatRow {
  const rankSum = r.ranks.reduce((a, n, i) => a + n * (i + 1), 0)
  return {
    avgRank: r.games ? rankSum / r.games : null,
    rankPct: r.ranks.map((n) => (r.games ? (n / r.games) * 100 : 0)),
    winPct: pct(r.wins, r.rounds),
    dealPct: pct(r.dealIns, r.rounds),
    openPct: pct(r.open, r.rounds),
    riichiPct: pct(r.riichi, r.rounds),
    avgWin: r.wins ? r.winPts / r.wins : null,
    avgDeal: r.dealIns ? r.dealPts / r.dealIns : null,
    unstable: r.games < 20,
  }
}
