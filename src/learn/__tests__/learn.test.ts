// Phase 5：AI思考モニター・押し引きの振り返り・CPU戦績
import { describe, expect, it, beforeEach } from 'vitest'
import { createGame, type GameState } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { parseKinds, type Kind, type Tile } from '../../engine/tiles'
import { autoStep } from '../../engine/controller'
import { buildMonitor, modelChoice } from '../aiMonitor'
import { reviewPushFold } from '../pushFoldReview'
import { loadCpuStats, recordGame, recordRound, resetCpuStats, summarizeRec } from '../../stats/cpuStats'

function setup(hand: string, opt: { dealerRiichi?: boolean } = {}): GameState {
  const s = createGame(DEFAULT_RULES, 3)
  const used = new Array(34).fill(0)
  const take = (k: Kind): Tile => k * 4 + used[k]++
  s.players.forEach((p) => { p.hand = []; p.discards = []; p.melds = []; p.riichi = false })
  s.players[0].hand = parseKinds(hand).map(take)
  s.players[0].drawn = s.players[0].hand[13]
  let seq = 1
  for (let i = 0; i < 8; i++) for (const seat of [1, 2, 3]) {
    const k = ([27, 28, 29, 30, 0, 8, 9, 17][(i + seat) % 8]) as Kind
    if (used[k] < 4) s.players[seat].discards.push({ tile: take(k), tsumogiri: false, riichi: false, calledBy: null, seq: seq++ })
  }
  s.drawIndex = 84
  s.dealer = opt.dealerRiichi ? 1 : 2
  if (opt.dealerRiichi) { s.players[1].riichi = true; s.players[1].riichiIndex = s.players[1].discards.length - 1 }
  s.discardSeq = seq
  s.phase = { type: 'action', afterCall: false }
  s.turn = 0
  return s
}

describe('AI思考モニター', () => {
  it('推奨打牌は最大3つ、相手3人の脅威、雀風別の比較（標準AIを含む）を出す', () => {
    const s = setup('234m567p345s66m78p5s')
    const m = buildMonitor(s)!
    expect(m.candidates.length).toBeGreaterThan(0)
    expect(m.candidates.length).toBeLessThanOrEqual(3)
    expect(m.candidates[0].score).toBe(100)
    expect(m.threats.map((t) => t.seat)).toEqual([3, 2, 1])
    expect(m.models[0].id).toBe('standard')
    expect(['積極攻撃', '攻撃優先', '攻守バランス', '回し打ち', '守備優先', 'ベタオリ']).toContain(m.strategy)
  })
  it('雀風別の比較は、局面（席0のCPU設定）を元に戻す', () => {
    const s = setup('234m567p345s66m78p5s')
    const before = JSON.stringify(s)
    modelChoice(s, 'kobayashi_go')
    expect(JSON.stringify(s)).toBe(before)
  })
  it('自分の手番でないときは評価しない（CPUの考えを漏らさない）', () => {
    const s = setup('234m567p345s66m78p5s')
    s.turn = 1
    expect(buildMonitor(s)).toBeNull()
  })
})

describe('押し引きの振り返り', () => {
  it('親リーチに遠くて安い手で、危険な真ん中の牌を押すと「押しすぎ」', () => {
    const s = setup('13m58m2p47p369s1z5z6z', { dealerRiichi: true })
    const tile = s.players[0].hand.find((t) => Math.floor(t / 4) === 4)! // 5萬（無スジ）
    const n = reviewPushFold(s, tile)
    expect(n?.kind).toBe('pushTooMuch')
  })
  it('リーチがなければ振り返らない', () => {
    const s = setup('234m567p345s66m78p5s')
    expect(reviewPushFold(s, s.players[0].hand[0])).toBeNull()
  })
})

describe('CPU戦績', () => {
  const mem = new Map<string, string>()
  beforeEach(() => {
    ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) }
    resetCpuStats()
  })
  it('局・対局ごとに、モデル別（標準AIは強さ別）とあなたの成績を貯める', () => {
    const g = createGame(undefined, 9)
    g.players[1].cpu = { profileId: 'kobayashi_go', level: 'strong', name: '', icon: '', color: '', pro: true }
    g.players[2].cpu = { profileId: 'standard', level: 'weak', name: '', icon: '', color: '', pro: false }
    g.players[3].cpu = { profileId: 'standard', level: 'weak', name: '', icon: '', color: '', pro: false }
    for (let i = 0; i < 5000; i++) {
      const r = autoStep(g, 'normal', [])
      if (r === 'roundEnd') { recordRound(g); break }
    }
    recordGame(g)
    const st = loadCpuStats()
    expect(st.models['kobayashi_go'].rounds).toBe(1)
    expect(st.models['standard:weak'].rounds).toBe(2)
    expect(st.models['standard:weak'].games).toBe(2)
    expect(st.player.games).toBe(1)
    const sum = summarizeRec(st.player)
    expect(sum.unstable).toBe(true)
    expect(sum.rankPct.reduce((a, b) => a + b, 0)).toBeCloseTo(100)
  })
})
