// 牌譜検討：8項目の評価・重要局面・押し引きの何切る化
import { describe, expect, it } from 'vitest'
import { createGame, getCallOptions, type GameState } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { kindOf, parseKinds, type Kind, type Tile } from '../../engine/tiles'
import { gradeMistake } from '../../coach/review'
import { analyzeAllLast, analyzeCall, analyzeDiscard, categoryScores, CATEGORIES, extractScenes, type ReplayGame } from '../replayAnalyzer'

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

describe('打牌の記録（押し引き・リーチ・打点）', () => {
  it('押しすぎの打牌は、押し引きの何切る問題として保存できる形になる', () => {
    const s = setup('13m58m2p47p369s1z5z6z7z', { dealerRiichi: true })
    const tile = s.players[0].hand.find((t) => kindOf(t) === 4)!
    const a = analyzeDiscard(s, tile, false, false)!
    expect(a.meta.threat).toBe(true)
    expect(a.meta.pf).toBe('pushTooMuch')
    expect(a.meta.dealIn!).toBeGreaterThan(a.meta.minDeal!)
    const d = a.drill!
    expect(d.mode).toBe('pushfold')
    expect(d.hand).toHaveLength(14)
    expect(d.best.length).toBeGreaterThan(0)
    expect(d.best).not.toContain(4)
    expect(d.pf!.threats[0].dealer).toBe(true)
    expect(d.pf!.rows.map((r) => r.kind)).toEqual([...new Set(d.hand)].sort((x, y) => x - y))
    // 再出題：保存した正解だけで採点する
    expect(gradeMistake(d, d.best[0]).ok).toBe(true)
    expect(gradeMistake(d, 4).ok).toBe(false)
  })

  it('リーチを受けていなければ押し引きは記録しない', () => {
    const s = setup('234m567p345s66m78p5s')
    const tile = s.players[0].hand.find((t) => kindOf(t) === 22)!
    const a = analyzeDiscard(s, tile, false, true)!
    expect(a.meta.threat).toBe(false)
    expect(a.meta.pf).toBeUndefined()
    expect(a.drill).toBeNull()
    // テンパイ（リーチできる）で、ダマを選んだことを記録
    expect(a.meta.sh).toBe(0)
    expect(a.meta.riichi?.chosen).toBe(false)
    expect(typeof a.meta.riichi?.rec).toBe('boolean')
  })

  it('リーチ中の自分は記録しない', () => {
    const s = setup('234m567p345s66m78p5s')
    s.players[0].riichi = true
    expect(analyzeDiscard(s, s.players[0].hand[0], false, false)).toBeNull()
  })
})

describe('鳴きの記録', () => {
  it('ポンできる牌が出たとき、あなたの選択とAIの推奨を記録する（ロン・鳴けない牌は記録しない）', () => {
    const s = setup('55z234m567p19s3478p')
    s.players[0].hand = s.players[0].hand.slice(0, 13)
    s.players[0].drawn = null
    const t = 4 * 31 + 2 // 白（3枚目）
    const opts = getCallOptions(s, 0, t, 3, false)!
    expect(opts.pon.length).toBeGreaterThan(0)
    s.phase = { type: 'response', tile: t, from: 3, kakan: false, options: [opts, null, null, null], responses: [null, null, null, null] }
    const ev = analyzeCall(s, opts, { type: 'pass' }, 4)!
    expect(ev.t).toBe('call')
    expect(ev.tile).toBe(31)
    expect(ev.chosen).toBe('pass')
    expect(['pass', 'pon', 'chi', 'minkan']).toContain(ev.rec)
    expect(analyzeCall(s, opts, { type: 'ron' }, 4)).toBeNull()
  })
})

describe('オーラスの条件', () => {
  it('オーラスの開始時に、1つ上の順位に上がる条件を記録する', () => {
    const s = setup('234m567p345s66m78p5s')
    s.roundWind = 1
    s.dealer = (s.startDealer + 3) % 4
    const scores = [21000, 30000, 26000, 23000]
    s.players.forEach((p, i) => (p.score = scores[i]))
    const e = analyzeAllLast(s)!
    expect(e.rank).toBe(4)
    expect(e.lines.join('\n')).toContain('3位に上がる条件')
    expect(e.lines.some((l) => l.includes('ツモ'))).toBe(true)
  })
  it('オーラスでなければ記録しない', () => {
    const s = setup('234m567p345s66m78p5s')
    s.roundWind = 0
    expect(analyzeAllLast(s)).toBeNull()
  })
})

describe('8項目の評価と重要局面', () => {
  const base = { threat: false, sh: 1, bestSh: 1 }
  const g: ReplayGame = {
    rank: 2,
    rounds: [
      {
        label: '東1局',
        delta: -3900,
        dealIn: 3900,
        decisions: [
          { verdict: 'best', chosen: 1, best: 1, m: { ...base, valueRatio: 1 } },
          { verdict: 'good', chosen: 2, best: 3, m: { ...base, valueRatio: 0.5, valueLoss: 2000 } },
          { verdict: 'bad', chosen: 4, best: 5, m: { ...base, sh: 2, valueRatio: 1 } },
          { verdict: 'soso', chosen: 6, best: 27, m: { threat: true, sh: 2, bestSh: 2, strategy: 'ベタオリ', pf: 'pushTooMuch', dealIn: 0.09, minDeal: 0 } },
          { verdict: 'best', chosen: 7, best: 7, m: { ...base, sh: 0, bestSh: 0, riichi: { chosen: false, rec: true, why: 'リーチで打点が上がる' } } },
        ],
        events: [{ t: 'call', turn: 2, tile: 31, from: '上家', chosen: 'pass', rec: 'pon', lines: ['ポンすると…'] }],
      },
      {
        label: '南4局',
        delta: 2000,
        win: 2000,
        rankAfter: 3,
        decisions: [{ verdict: 'best', chosen: 8, best: 8 }],
        events: [{ t: 'allLast', rank: 3, score: 22000, lines: ['オーラス開始時：あなたは3位（22000点）。', '2位に上がる条件（目安）：', '・ツモ：満貫（2000-4000点）以上'] }],
      },
    ],
  }

  it('8項目すべてを出し、対象が3回未満の項目は点数を出さない', () => {
    const cs = categoryScores(g)
    expect(cs.map((c) => c.cat)).toEqual(CATEGORIES)
    const by = Object.fromEntries(cs.map((c) => [c.cat, c]))
    expect(by.efficiency.n).toBe(5)
    expect(by.efficiency.score).toBe(Math.round(((1 + 0.85 + 0 + 1 + 1) / 5) * 100))
    expect(by.pushfold.score).toBeNull()
    expect(by.call.score).toBeNull()
    expect(by.call.n).toBe(1)
    expect(by.value.score).toBe(Math.round(((1 + 0.5 + 1) / 3) * 100))
    expect(by.placement.resultBased).toBe(true)
    expect(by.placement.score).toBe(75)
    expect(by.defense.basis.join('')).toContain('評価に入れていません')
    for (const c of cs) expect(c.basis.length).toBeGreaterThan(0)
  })

  it('重要局面：押し引き・鳴きの見逃し・リーチ判断・オーラス条件・打点を、重要な順に出す', () => {
    const sc = extractScenes(g)
    const kinds = sc.map((x) => x.kind)
    expect(kinds[0]).toBe('pushfold')
    expect(kinds).toContain('call')
    expect(kinds).toContain('riichi')
    expect(kinds).toContain('allLast')
    expect(kinds).toContain('value')
    expect(sc.find((x) => x.kind === 'call')!.title).toContain('見逃し')
    expect(sc.find((x) => x.kind === 'allLast')!.lines.join('')).toContain('順位は上がりませんでした')
  })

  it('記録のない古いレポートでもエラーにならない', () => {
    const old: ReplayGame = { rank: null, rounds: [{ label: '東1局', delta: 0, decisions: [{ verdict: 'best', chosen: 1, best: 1 }] }] }
    expect(categoryScores(old)).toHaveLength(8)
    expect(extractScenes(old)).toEqual([])
  })
})
