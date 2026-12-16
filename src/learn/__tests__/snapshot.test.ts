// 場の状況の記録
import { describe, expect, it } from 'vitest'
import { createGame, startRound } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { takeSnap } from '../snapshot'

describe('takeSnap', () => {
  it('手牌・ツモ牌・河・点数・ドラ表示を記録し、JSONにできる', () => {
    const s = createGame(DEFAULT_RULES, 7)
    startRound(s)
    const me = s.players[0]
    const sn = takeSnap(s)
    expect(sn.p).toHaveLength(4)
    expect(sn.p[0].s).toBe(me.score)
    expect(sn.di.length).toBeGreaterThanOrEqual(1)
    expect(sn.hand.length + (sn.dr === null ? 0 : 1)).toBe(me.hand.length)
    expect(JSON.parse(JSON.stringify(sn))).toEqual(sn)
  })
  it('河のフラグ（ツモ切り・リーチ宣言牌・鳴かれた）を符号化する', () => {
    const s = createGame(DEFAULT_RULES, 7)
    startRound(s)
    const p = s.players[1]
    p.discards.push({ tile: 4, tsumogiri: true, riichi: true, calledBy: null, seq: 1 })
    p.riichi = true
    p.riichiIndex = p.discards.length - 1
    p.discards.push({ tile: 8, tsumogiri: false, riichi: false, calledBy: 2, seq: 2 })
    const c = takeSnap(s).p[1].c
    expect(c[0] & 7).toBe(1 + 2)
    expect(c[1] & 7).toBe(4)
    expect(takeSnap(s).p[1].r).toBe(0)
  })
})
