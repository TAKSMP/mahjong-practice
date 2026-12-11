import { describe, expect, it } from 'vitest'
import { createGame, liveRemaining } from '../engine/game'
import { DEFAULT_RULES } from '../engine/rules'
import { gameBgm, HAITEI_NEAR } from '../bgmScene'

const g = () => createGame({ ...DEFAULT_RULES }, 3)

describe('対局のBGMの選び方', () => {
  it('親・子', () => {
    const s = g()
    s.dealer = 0
    expect(gameBgm(s)).toBe('normal-dealer')
    s.dealer = 2
    expect(gameBgm(s)).toBe('normal-child')
  })
  it('オーラス（半荘は南4局）', () => {
    const s = g()
    s.roundWind = 1
    s.dealer = (s.startDealer + 3) % 4
    expect(gameBgm(s)).toBe('all-last')
  })
  it('ハイテイ間近（山の残りが少ない）はオーラスより優先', () => {
    const s = g()
    s.roundWind = 1
    s.dealer = (s.startDealer + 3) % 4
    while (liveRemaining(s) > HAITEI_NEAR) s.drawIndex++
    expect(gameBgm(s)).toBe('haitei')
  })
  it('リーチ：相手・自分・両方', () => {
    const s = g()
    s.players[2].riichi = true
    expect(gameBgm(s)).toBe('riichi-other')
    s.players[0].riichi = true
    expect(gameBgm(s)).toBe('riichi-both')
    s.players[2].riichi = false
    expect(gameBgm(s)).toBe('riichi-self')
  })
  it('局の結果（点数計算）が最優先', () => {
    const s = g()
    s.players[0].riichi = true
    s.phase = { type: 'roundEnd' } as never
    expect(gameBgm(s)).toBe('score')
  })
})
