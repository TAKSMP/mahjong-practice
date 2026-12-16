// CPU の思考ログ・雀風の調整
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGame, nextRound } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { autoStep } from '../../engine/controller'
import { cpuThink } from '../../engine/telepathy'
import { cpuTurnAction } from '../../engine/ai'
import { baseProfileById, loadStyleOverrides, profileById, saveStyleOverrides } from '../../engine/cpuProfiles'
import { condTags, styleOf } from '../../engine/pushFold'
import { actText, loadCpuLog, saveCpuLog, toLogEntry } from '../cpuLog'
import { suggestTuning } from '../../stats/styleTuning'
import type { CpuStatsStore, StatRec } from '../../stats/cpuStats'

function memoryStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() }
}
beforeEach(() => {
  ;(globalThis as { localStorage?: unknown }).localStorage = memoryStorage()
})
afterEach(() => {
  saveStyleOverrides({})
  delete (globalThis as { localStorage?: unknown }).localStorage
})

describe('CPUの思考ログ', () => {
  it('記録する行動は、実際の CPU の行動と同じ（心の声と打牌が一致）', () => {
    const s = createGame(DEFAULT_RULES, 11)
    let n = 0
    for (let i = 0; i < 1500 && n < 40 && s.phase.type !== 'gameEnd'; i++) {
      if (s.phase.type === 'action' && s.turn !== 0) {
        const th = cpuThink(s, s.turn, 'strong')
        expect(th.action).toEqual(cpuTurnAction(s, s.turn, 'strong'))
        const e = toLogEntry(s, th)
        expect(e.seat).toBe(s.turn)
        expect(e.turn).toBe(s.players[s.turn].discards.length + 1)
        expect(e.hand).toHaveLength(s.players[s.turn].hand.length)
        expect(e.lines.length).toBeGreaterThan(0)
        expect(e.act).toBe(actText(th.action))
        n++
      }
      if (autoStep(s, 'strong', []) === 'roundEnd') nextRound(s)
    }
    expect(n).toBe(40)
  })
  it('直近3対局だけ保存する', () => {
    const e = { r: '東1局', seat: 1, name: '下家', turn: 1, act: '打 東', hand: [27], lines: ['x'] }
    for (const id of ['a', 'b', 'c', 'd']) saveCpuLog(id, [e])
    expect(loadCpuLog('a')).toBeNull()
    expect(loadCpuLog('d')).toHaveLength(1)
    expect(loadCpuLog('b')).toHaveLength(1)
  })
})

describe('雀風の調整', () => {
  const pro = 'shibukawa_nanba'
  it('調整した係数が、その場で AI（styleOf）に反映され、範囲内に収まる', () => {
    const before = profileById(pro).params.openCall
    saveStyleOverrides({ [pro]: { openCall: 1.4, riichi: 9 } })
    expect(profileById(pro).params.openCall).toBe(1.4)
    expect(profileById(pro).params.riichi).toBe(1.6)
    expect(profileById(pro).tuned).toBe(true)
    expect(baseProfileById(pro).params.openCall).toBe(before)
    const s = createGame(DEFAULT_RULES, 1)
    s.players[1].cpu = { profileId: pro, level: 'strong', name: 'x', icon: '', color: '', pro: true }
    const cond = profileById(pro).cond?.call ?? {}
    const f = condTags(s, 1).reduce((x, tg) => x * (cond[tg] ?? 1), 1)
    expect(styleOf(s, 1).openCall).toBeCloseTo(1.4 * f, 6)
    saveStyleOverrides({})
    expect(profileById(pro).params.openCall).toBe(before)
  })
  it('標準AIは調整しない・較正値と同じ値は保存しない', () => {
    saveStyleOverrides({ standard: { openCall: 1.5 }, [pro]: { openCall: baseProfileById(pro).params.openCall } })
    expect(profileById('standard').params.openCall).toBe(1)
    expect(loadStyleOverrides()).toEqual({})
  })

  const rec = (games: number, rounds: number, open: number, riichi: number, dealIns: number): StatRec => ({ games, ranks: [0, 0, 0, games], rounds, wins: 0, winPts: 0, dealIns, dealPts: 0, riichi, open })
  it('対局数が足りないときは提案しない', () => {
    const st: CpuStatsStore = { version: 1, player: rec(0, 0, 0, 0, 0), models: { [pro]: rec(5, 40, 10, 8, 4) } }
    const a = suggestTuning(pro, st)
    expect(a.ready).toBe(false)
    expect(a.note).toContain('20対局')
  })
  it('副露がほかのCPUより強く出すぎていれば、副露の係数を下げる提案をする（1回の変更は15%まで）', () => {
    const st: CpuStatsStore = {
      version: 1,
      player: rec(0, 0, 0, 0, 0),
      models: { [pro]: rec(25, 200, 120, 40, 24), 'standard:strong': rec(40, 400, 120, 80, 48) },
    }
    const a = suggestTuning(pro, st)
    expect(a.ready).toBe(true)
    const s = a.items.find((x) => x.key === 'openCall')!
    expect(s.appRatio).toBe(2)
    expect(s.proposed).toBeLessThan(s.current)
    expect(s.proposed).toBeGreaterThanOrEqual(baseProfileById(pro).params.openCall * 0.85 - 0.001)
    expect(a.items.find((x) => x.key === 'riichi')).toBeUndefined()
  })
  it('標準AIには提案しない', () => {
    expect(suggestTuning('standard', { version: 1, player: rec(0, 0, 0, 0, 0), models: {} }).ready).toBe(false)
  })
})
