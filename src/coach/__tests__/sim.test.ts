import { describe, expect, it } from 'vitest'
import { autoStep } from '../../engine/controller'
import { createGame, nextRound } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { cpuTurnAction } from '../../engine/ai'
import { applyTurnAction } from '../../engine/game'
import { runCoach } from '../engine'

// 実際の対局で、自分のツモ・打牌のたびにコーチを動かしても、例外が出ず、十分に速いこと
describe('実戦でのコーチ判定', () => {
  it('半荘の自分の手番すべてで動く', () => {
    let calls = 0
    let worst = 0
    let total = 0
    for (const seed of [3, 11, 29]) {
      const s = createGame({ ...DEFAULT_RULES }, seed)
      let steps = 0
      while (steps++ < 50000) {
        if (s.phase.type === 'action' && s.turn === 0) {
          const t0 = performance.now()
          const ms = runCoach(s, 'draw')
          const a = cpuTurnAction(s, 0, 'normal')
          const before = s.players[0].hand.slice()
          applyTurnAction(s, a)
          if (a.type === 'discard') runCoach(s, 'discard', { tile: a.tile, handBefore: before })
          const dt = performance.now() - t0
          worst = Math.max(worst, dt)
          total += dt
          calls++
          for (const m of ms) expect(m.reason.text.length).toBeGreaterThan(0)
          continue
        }
        const r = autoStep(s, 'normal', [])
        if (r === 'roundEnd') nextRound(s)
        if (r === 'gameEnd') break
      }
    }
    expect(calls).toBeGreaterThan(50)
    // 1手あたりの平均（ツモ時＋打牌時）
    expect(total / calls).toBeLessThan(60)
    console.log(`coach: ${calls} turns, avg ${(total / calls).toFixed(1)}ms, worst ${worst.toFixed(1)}ms`)
  })
})

describe('第5段階のルールが実戦で動く', () => {
  it('押し引き・河の読み・順位・単騎が、例外なく、十分速く発火する', () => {
    const hits = new Map<string, number>()
    let calls = 0
    let total = 0
    for (const seed of [5, 17, 31, 47]) {
      const s = createGame({ ...DEFAULT_RULES }, seed)
      let steps = 0
      while (steps++ < 60000) {
        if (s.phase.type === 'action' && s.turn === 0) {
          const t0 = performance.now()
          for (const m of runCoach(s, 'manual')) hits.set(m.ruleId, (hits.get(m.ruleId) ?? 0) + 1)
          total += performance.now() - t0
          calls++
          const a = cpuTurnAction(s, 0, 'normal')
          applyTurnAction(s, a)
          continue
        }
        const r = autoStep(s, 'normal', [])
        if (r === 'roundEnd') {
          for (const t of ['win', 'draw-game'] as const) for (const m of runCoach(s, t)) hits.set(m.ruleId, (hits.get(m.ruleId) ?? 0) + 1)
          nextRound(s)
          for (const t of ['deal', 'allLast'] as const) for (const m of runCoach(s, t)) hits.set(m.ruleId, (hits.get(m.ruleId) ?? 0) + 1)
        }
        if (r === 'gameEnd') {
          for (const m of runCoach(s, 'gameEnd')) hits.set(m.ruleId, (hits.get(m.ruleId) ?? 0) + 1)
          break
        }
      }
    }
    console.log('stage5 hits', JSON.stringify([...hits].filter(([k]) => /^(read|push|tanki|rank)\./.test(k))), `avg ${(total / calls).toFixed(1)}ms`)
    expect(total / calls).toBeLessThan(120)
    expect([...hits.keys()].some((k) => k.startsWith('read.'))).toBe(true)
    expect(hits.get('push.judge') ?? 0).toBeGreaterThan(0)
    expect(hits.get('rank.start') ?? 0).toBeGreaterThan(0)
  })
})
