// 牌譜：記録した操作から、対局をそのまま再現できる
import { afterEach, describe, expect, it } from 'vitest'
import { autoStep } from '../../engine/controller'
import { cloneState, createGame, nextRound, setKifuHook, type GameState } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { liveMark, recordOp, replayRound, resumeLive, rewindLive, type LiveKifu } from '../kifu'

afterEach(() => setKifuHook(null))

function play(seed: number) {
  const s = createGame(DEFAULT_RULES, seed)
  const live = resumeLive(s, null)
  setKifuHook((st, op) => { if (st === s) recordOp(live, st, op) })
  const ends: GameState[] = []
  for (let i = 0; i < 20000 && s.phase.type !== 'gameEnd'; i++) {
    const r = autoStep(s, 'normal', [])
    if (r === 'roundEnd') { ends.push(cloneState(s)); nextRound(s) }
  }
  setKifuHook(null)
  return { s, live, ends }
}

describe('牌譜の記録と再生', () => {
  it('全局を記録し、再生すると各局の終わりの状態と一致する', () => {
    const { live, ends } = play(5)
    expect(live.rounds.length).toBe(ends.length)
    live.rounds.forEach((r, i) => {
      const f = replayRound(r)
      const last = f[f.length - 1].s
      expect(last.phase.type).toBe('roundEnd')
      expect(last.players.map((p) => p.score)).toEqual(ends[i].players.map((p) => p.score))
      expect(last.players.map((p) => p.discards.length)).toEqual(ends[i].players.map((p) => p.discards.length))
    })
    expect(JSON.stringify(live).length).toBeLessThan(80000)
  }, 60000)
  it('AI が複製した状態の操作は記録しない・待ったで巻き戻せる', () => {
    const s = createGame(DEFAULT_RULES, 9)
    const live: LiveKifu = resumeLive(s, null)
    setKifuHook((st, op) => { if (st === s) recordOp(live, st, op) })
    autoStep(cloneState(s), 'normal', [])
    expect(live.rounds[0].ops).toHaveLength(0)
    autoStep(s, 'normal', [])
    const m = liveMark(live)
    autoStep(s, 'normal', [])
    autoStep(s, 'normal', [])
    rewindLive(live, m)
    expect(live.rounds[0].ops).toHaveLength(1)
  })
  it('途中から開いたときは、保存中の記録を今の状態まで切り詰めて引き継ぐ', () => {
    const s = createGame(DEFAULT_RULES, 3)
    const live = resumeLive(s, null)
    setKifuHook((st, op) => { if (st === s) recordOp(live, st, op) })
    for (let i = 0; i < 12; i++) autoStep(s, 'normal', [])
    const mid = cloneState(s)
    for (let i = 0; i < 6; i++) autoStep(s, 'normal', [])
    setKifuHook(null)
    const saved = JSON.parse(JSON.stringify(live))
    const r = resumeLive(mid, saved)
    const f = replayRound(r.rounds[0])
    expect(f[f.length - 1].s.players.map((p) => p.discards.length)).toEqual(mid.players.map((p) => p.discards.length))
  })
})
