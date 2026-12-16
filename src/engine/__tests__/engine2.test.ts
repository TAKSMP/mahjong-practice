// Phase 2 共通AIエンジン：複合形・先読み・受け入れ・待ちの種類ごとの危険度・相手のテンパイ推定
import { describe, expect, it } from 'vitest'
import { analyzeShapes, nidoUke } from '../shapes'
import { lookahead, waitShape } from '../handQuality'
import { shanten, ukeire } from '../shanten'
import { createGame, type GameState } from '../game'
import { DEFAULT_RULES } from '../rules'
import { tileDanger } from '../safety'
import { readOpponent } from '../opponent'

/** '344m 55p 1z' のような表記 → 34種の枚数 */
function C(str: string): number[] {
  const c = new Array(34).fill(0)
  for (const part of str.match(/\d+[mpsz]/g) ?? []) {
    const base = { m: 0, p: 9, s: 18, z: 27 }[part.slice(-1) as 'm']
    for (const d of part.slice(0, -1)) c[base + Number(d) - 1]++
  }
  return c
}
const types = (str: string) => analyzeShapes(C(str), true).map((x) => x.type)

describe('複合形（ShapeAnalyzer）', () => {
  it('形の名前を見つける', () => {
    expect(types('344m')).toEqual(['両面対子'])
    expect(types('244p')).toEqual(['嵌張対子'])
    expect(types('135s')).toEqual(['リャンカン'])
    expect(types('2345m')).toEqual(['4連形'])
    expect(types('23456p')).toEqual(['5連形'])
    expect(types('3455m')).toEqual(['亜両面'])
    expect(types('3445m')).toEqual(['中ぶくれ'])
    expect(types('3335m')).toEqual(['暗刻＋順子'])
  })
  it('有効牌は、実際に牌を足して数え直した結果（両面対子 344 なら 2・4・5 で面子になる）', () => {
    const s = analyzeShapes(C('344m'), true)[0]
    for (const k of [1, 3, 4]) expect(s.improves).toContain(k)
  })
  it('二度受け（2334 は 1・4 待ちが重なる）を見つける', () => {
    expect(nidoUke(C('2334m')).length).toBeGreaterThan(0)
  })
})

describe('受け入れ（実質枚数）', () => {
  it('自分の手牌と見えている牌を差し引き、二重に数えない', () => {
    const c = C('123m 456m 789m 11p 34p 9s') // 9s 切りで 34p 待ち（2p・5p）
    c[26]-- // 9s を切った 13 枚
    const vis = new Array(34).fill(0)
    vis[10] = 2 // 2p が河に2枚
    const u = ukeire(c, 0, vis)
    const p2 = u.tiles.find((t) => t.kind === 10)!
    const p5 = u.tiles.find((t) => t.kind === 13)!
    expect(p2.remaining).toBe(2)
    expect(p5.remaining).toBe(4)
  })
})

describe('先読み（良形テンパイ率）', () => {
  it('待ちの形：両面は良形、シャンポン・嵌張は愚形', () => {
    const none = new Array(34).fill(0)
    expect(waitShape(C('123m 456m 789m 11p 34p'), 0, none).good).toBe(true)
    expect(waitShape(C('123m 456m 789m 11p 35p'), 0, none).good).toBe(false)
    expect(waitShape(C('123m 456m 789m 11p 33s'), 0, none).good).toBe(false)
  })
  it('受け入れが多くても愚形が多い形より、良形になりやすい形を高く評価できる', () => {
    const none = new Array(34).fill(0)
    // 両面＋両面のイーシャンテン（雀頭あり）
    const good = C('123m 456m 11p 34p 67s 9s')
    const q1 = lookahead(good, 0, none.slice(), shanten(good), ukeire(good, 0, none).tiles)
    // 嵌張＋嵌張のイーシャンテン
    const bad = C('123m 456m 11p 35p 79s 9m')
    const q2 = lookahead(bad, 0, none.slice(), shanten(bad), ukeire(bad, 0, none).tiles)
    expect(q1.goodTenpaiRate!).toBeGreaterThan(0.9)
    expect(q2.goodTenpaiRate!).toBeLessThan(q1.goodTenpaiRate!)
  })
})

/** 危険度テスト用の局面 */
function setup(): GameState {
  const s = createGame(DEFAULT_RULES, 1)
  for (const p of s.players) {
    p.hand = []
    p.discards = []
    p.melds = []
  }
  s.players[1].riichi = true
  return s
}
const discard = (s: GameState, seat: number, k: number, i = 0, tsumogiri = false) => {
  s.players[seat].discards.push({ tile: k * 4 + i, tsumogiri, riichi: false, calledBy: null, seq: s.discardSeq++ })
}

describe('待ちの種類ごとの危険度（DangerCalculator）', () => {
  it('4萬が現物でも、1萬・7萬は両面以外（嵌張・辺張・シャンポン・単騎）に当たる可能性が残る', () => {
    const s = setup()
    discard(s, 1, 3) // 4萬
    const one = tileDanger(s, 0, 0)
    expect(one.score).toBeGreaterThan(0)
    expect(one.waits!.find((w) => w.type === '両面')!.possible).toBe(false)
    expect(one.waits!.find((w) => w.type === 'シャンポン')!.possible).toBe(true)
    const seven = tileDanger(s, 0, 6)
    expect(seven.waits!.find((w) => w.type === '両面')!.possible).toBe(false) // 下側（56）はスジで否定
    expect(seven.waits!.find((w) => w.type === '辺張')!.possible).toBe(true) // 上側（89）の辺張は残る
    expect(seven.waits!.find((w) => w.type === '嵌張')!.possible).toBe(true)
  })
  it('壁は否定できる待ちだけを消し、絶対安全にはしない', () => {
    const s = setup()
    for (let i = 0; i < 4; i++) discard(s, 2, 1, i) // 2萬×4（対面の河）
    const one = tileDanger(s, 0, 0)
    expect(one.waits!.find((w) => w.type === '両面')!.possible).toBe(false)
    expect(one.waits!.find((w) => w.type === '単騎')!.possible).toBe(true)
    expect(one.score).toBeGreaterThan(0)
  })
  it('現物は、その相手に対してだけ安全（別の相手には安全とは限らない）', () => {
    const s = setup()
    s.players[3].riichi = true
    discard(s, 1, 13) // 5筒：下家の現物
    const d = tileDanger(s, 0, 13)
    expect(d.target).toBe(3)
    expect(d.score).toBeGreaterThan(0)
  })
})

describe('相手のテンパイ推定（OpponentAnalyzer）', () => {
  it('副露が多く、ツモ切りが続く相手ほどテンパイしていそう', () => {
    const s = setup()
    s.players[1].riichi = false
    const a = readOpponent(s, 2).tenpai
    for (let i = 0; i < 8; i++) discard(s, 2, 27 + (i % 7), i % 4, i >= 4)
    s.players[2].melds = [
      { type: 'pon', tiles: [31 * 4, 31 * 4 + 1, 31 * 4 + 2], from: 1, calledTile: 31 * 4 } as never,
      { type: 'pon', tiles: [32 * 4, 32 * 4 + 1, 32 * 4 + 2], from: 1, calledTile: 32 * 4 } as never,
    ]
    const b = readOpponent(s, 2)
    expect(b.tenpai).toBeGreaterThan(a)
    expect(b.yakuHints.join('')).toContain('役牌')
  })
})
