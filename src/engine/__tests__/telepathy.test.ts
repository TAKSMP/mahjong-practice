import { describe, expect, it } from 'vitest'
import { createGame, applyTurnAction } from '../game'
import { autoStep } from '../controller'
import { cpuTurnAction } from '../ai'
import { cpuThink } from '../telepathy'

describe('telepathy', () => {
  for (const level of ['weak', 'normal', 'strong'] as const) {
    it(`考えと行動が一致し、心の声が出る（${level}）`, () => {
      let checked = 0
      for (const seed of [3, 7, 11]) {
        const s = createGame(undefined, seed)
        for (let i = 0; i < 300; i++) {
          if (s.phase.type === 'action' && s.turn !== 0) {
            const th = cpuThink(s, s.turn, level)
            expect(th.action).toEqual(cpuTurnAction(s, s.turn, level))
            expect(th.lines.length).toBeGreaterThan(0)
            for (const l of th.lines) expect(l).not.toMatch(/undefined|NaN/)
            checked++
            applyTurnAction(s, th.action)
            continue
          }
          const r = autoStep(s, level, [])
          if (r === 'roundEnd' || r === 'gameEnd') break
        }
      }
      expect(checked).toBeGreaterThan(10)
    })
  }
  it('強いCPUほど考えが長い（平均）', () => {
    const avg = (level: 'weak' | 'strong') => {
      let n = 0, len = 0
      const s = createGame(undefined, 5)
      for (let i = 0; i < 200; i++) {
        if (s.phase.type === 'action' && s.turn !== 0) {
          const th = cpuThink(s, s.turn, level)
          len += th.lines.join('').length; n++
          applyTurnAction(s, th.action); continue
        }
        const r = autoStep(s, level, [])
        if (r === 'roundEnd' || r === 'gameEnd') break
      }
      return len / n
    }
    expect(avg('strong')).toBeGreaterThan(avg('weak'))
  })
})
