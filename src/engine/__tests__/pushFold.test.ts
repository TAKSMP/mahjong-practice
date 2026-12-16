// Phase 3：押し引き・リーチ判断・鳴き判断（局面ごとの評価値として動くか）
import { describe, expect, it } from 'vitest'
import { createGame, type GameState } from '../game'
import { DEFAULT_RULES } from '../rules'
import { parseKinds, type Kind, type Tile } from '../tiles'
import { evaluateDiscards } from '../analysis'
import { threats } from '../safety'
import { callWorth, decidePushFold, riichiOrDama } from '../pushFold'
import { cpuTurnAction } from '../ai'

/** 自分（席0）の手牌と、下家のリーチ・河を作る */
function setup(hand: string, opt: { riichi?: boolean; dealerRiichi?: boolean; discards?: Kind[]; turn?: number; myDealer?: boolean } = {}): GameState {
  const s = createGame(DEFAULT_RULES, 3)
  s.roundWind = 0
  const used = new Array(34).fill(0)
  const take = (k: Kind): Tile => k * 4 + used[k]++
  const me = s.players[0]
  me.hand = parseKinds(hand).map(take)
  me.drawn = me.hand[me.hand.length - 1]
  me.discards = []
  me.melds = []
  let seq = 1
  for (const seat of [1, 2, 3]) {
    const p = s.players[seat]
    p.melds = []
    p.riichi = false
    p.discards = []
  }
  const n = opt.turn ?? 8
  for (let i = 0; i < n; i++) {
    for (const seat of [0, 1, 2, 3]) {
      // 河：字牌と端牌（当たりにくい牌）で埋める
      const k = opt.discards?.[i] !== undefined && seat === 1 ? opt.discards[i] : ([27, 28, 29, 30, 0, 8, 9, 17][(i + seat) % 8] as Kind)
      if (used[k] >= 4) continue
      s.players[seat].discards.push({ tile: take(k), tsumogiri: false, riichi: false, calledBy: null, seq: seq++ })
    }
  }
  s.drawIndex = 52 + n * 4
  s.dealer = opt.myDealer ? 0 : opt.dealerRiichi ? 1 : 2
  if (opt.riichi || opt.dealerRiichi) {
    s.players[1].riichi = true
    s.players[1].riichiIndex = s.players[1].discards.length - 1
  }
  s.discardSeq = seq
  s.phase = { type: 'action', afterCall: false }
  s.turn = 0
  return s
}

const decide = (s: GameState) => decidePushFold(s, 0, evaluateDiscards(s, 0, true, 'auto', 1), threats(s, 0).filter((t) => t.reason === 'riichi'))

describe('押し引き（PushFoldEvaluator）', () => {
  it('良形テンパイなら、リーチを受けても押す', () => {
    // 5索を切れば 6・9筒待ちのテンパイ
    const s = setup('234m567p345s66m78p5s', { riichi: true })
    const d = decide(s)
    expect(d.best.e.shanten).toBe(0)
    expect(['積極攻撃', '攻撃優先', '回し打ち']).toContain(d.strategy)
  })
  it('親リーチに対して、安くて遠い手（3シャンテン）はベタオリする', () => {
    // 下家（親）のリーチ。現物は河にある字牌・端牌
    const s = setup('13m58m2p47p369s1z5z6z', { dealerRiichi: true })
    const d = decide(s)
    // 一番放銃しにくい牌（現物）を選ぶ
    expect(d.best.dealIn).toBeLessThanOrEqual(Math.min(...d.scores.map((x) => x.dealIn)) + 1e-9)
    expect(d.best.e.danger.label).toBe('現物')
  })
  it('リーチがなければ攻める（方針の理由も出る）', () => {
    const s = setup('234m567p345s66m78p5s')
    const d = decidePushFold(s, 0, evaluateDiscards(s, 0, true, 'auto', 1), [])
    expect(d.strategy).toMatch(/攻撃/)
    expect(d.why.length).toBeGreaterThan(0)
  })
})

describe('リーチ・ダマ（RiichiEvaluator）', () => {
  it('役なしテンパイはリーチする', () => {
    const s = setup('234m567p345s66m78p5s')
    const e = evaluateDiscards(s, 0, true, 'auto', 1).find((x) => x.kind === 22)!
    expect(riichiOrDama(s, 0, e, []).riichi).toBe(true)
  })
  it('つよいCPUは、役なしの良形テンパイでリーチを宣言する', () => {
    const s = setup('234m567p345s66m78p5s')
    const a = cpuTurnAction(s, 0, 'strong')
    expect(a).toMatchObject({ type: 'discard', riichi: true })
  })
})

describe('鳴き（CallEvaluator）', () => {
  it('役牌ポンでシャンテンが進むなら鳴く', () => {
    const s = setup('234m567p345s66m78p5s')
    expect(callWorth(s, 0, { shBefore: 2, shAfter: 1, yakuOk: true, yakuhai: true, doraInCall: 0, closedValue: 2000 })).toBe(true)
  })
  it('役がない鳴きはしない', () => {
    const s = setup('234m567p345s66m78p5s')
    expect(callWorth(s, 0, { shBefore: 2, shAfter: 1, yakuOk: false, yakuhai: false, doraInCall: 0, closedValue: 2000 })).toBe(false)
  })
  it('門前で高い手（満貫級）は、シャンテンが1つ進むだけの鳴きをしない', () => {
    const s = setup('234m567p345s66m78p5s')
    expect(callWorth(s, 0, { shBefore: 2, shAfter: 1, yakuOk: true, yakuhai: false, doraInCall: 0, closedValue: 8000 })).toBe(false)
  })
})
