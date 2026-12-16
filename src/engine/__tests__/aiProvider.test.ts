// AIProvider：外部エンジンの差し替えと、ルールベースAIへのフォールバック
import { afterEach, describe, expect, it } from 'vitest'
import { createGame, nextRound, type GameState } from '../game'
import { DEFAULT_RULES } from '../rules'
import { autoStep } from '../controller'
import { cpuTurnAction } from '../ai'
import { decideTurn, mjaiTile, observe, registerProvider, setActiveProvider, type AIProvider } from '../aiProvider'

function toCpuTurn(seed: number): GameState {
  const s = createGame(DEFAULT_RULES, seed)
  for (let i = 0; i < 400; i++) {
    if (s.phase.type === 'action' && s.turn !== 0) return s
    if (autoStep(s, 'normal', []) === 'roundEnd') nextRound(s)
  }
  throw new Error('no cpu turn')
}

afterEach(() => {
  setActiveProvider('rule')
})

describe('AIProvider', () => {
  it('既定はルールベースAIで、行動はこれまでと同じ', () => {
    const s = toCpuTurn(3)
    const d = decideTurn(s, s.turn, 'strong')
    expect(d.provider).toBe('rule')
    expect(d.action).toEqual(cpuTurnAction(s, s.turn, 'strong'))
  })

  it('外部エンジンには、その席から見える情報だけを渡す（相手の手牌・山は渡さない）', () => {
    const s = toCpuTurn(4)
    const o = observe(s, s.turn)
    const json = JSON.stringify(o)
    expect(o.hand).toHaveLength(s.players[s.turn].hand.length)
    expect(json).not.toContain('"wall"')
    expect(Object.keys(o.players[0])).toEqual(['discards', 'melds', 'riichi'])
    for (const t of o.hand) expect(t).toMatch(/^([1-9][mps]r?|[ESWNPFC])$/)
  })

  it('外部エンジンの答えがルール上できる打牌なら使い、できない・失敗したときはルールベースAIに戻る', () => {
    const s = toCpuTurn(5)
    const seat = s.turn
    const last = s.players[seat].hand[s.players[seat].hand.length - 1]
    let mode: 'ok' | 'bad' | 'throw' | 'null' = 'ok'
    const ext: AIProvider = {
      id: 'test-ext',
      name: 'テスト用',
      ready: () => true,
      turn: () => {
        if (mode === 'throw') throw new Error('boom')
        if (mode === 'null') return null
        return { type: 'discard', tile: mode === 'ok' ? mjaiTile(s, last) : '9z' }
      },
    }
    registerProvider(ext)
    expect(setActiveProvider('test-ext')).toBe(true)
    const ok = decideTurn(s, seat, 'strong')
    expect(ok.provider).toBe('test-ext')
    expect(ok.action).toMatchObject({ type: 'discard' })
    for (const m of ['bad', 'throw', 'null'] as const) {
      mode = m
      const d = decideTurn(s, seat, 'strong')
      expect(d.provider).toBe('rule')
      expect(d.action).toEqual(cpuTurnAction(s, seat, 'strong'))
    }
  })

  it('読み込みが終わっていない外部エンジンは使わない', () => {
    const s = toCpuTurn(6)
    registerProvider({ id: 'loading', name: '読み込み中', ready: () => false, turn: () => ({ type: 'tsumo' }) })
    setActiveProvider('loading')
    expect(decideTurn(s, s.turn, 'normal').provider).toBe('rule')
    expect(setActiveProvider('missing')).toBe(false)
  })
})
