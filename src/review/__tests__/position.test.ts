import { describe, expect, it } from 'vitest'
import { parseTiles } from '../../quiz/util'
import { parseKinds } from '../../engine/tiles'
import { analyzePosition, tilesToString, validate, type PositionInput } from '../position'

const pos = (hand: string, extra: Partial<PositionInput> = {}): PositionInput => ({
  hand: parseTiles(hand),
  melds: [],
  doraIndicators: [],
  rw: 0,
  sw: 1,
  ...extra,
})

describe('局面の分析', () => {
  it('孤立した字牌を切るのが最善。理由と型（A1）が出る', () => {
    const a = analyzePosition(pos('3m4m7m8m9m1p3p6p7p8p6s7s8s北'))
    expect(a.ok).toBe(true)
    expect(a.best).toEqual(parseKinds('北'))
    expect(a.lines.join('')).toContain('北（ペー）を切ること')
    expect(a.patterns).toContain('A1')
  })

  it('実際に切った牌を評価する（カンチャンを崩した → 受け入れが減った）', () => {
    const p = pos('3m4m7m8m9m1p3p6p7p8p6s7s8s北')
    const idx = p.hand.findIndex((t) => t.kind === parseKinds('1p')[0])
    const a = analyzePosition({ ...p, played: idx })
    expect(a.verdict?.label).toBe('要注意')
    expect(a.verdict?.lines.join('')).toContain('イーピンを切ると')
    const best = analyzePosition({ ...p, played: 13 })
    expect(best.verdict?.label).toBe('最善')
  })

  it('テンパイになる切り方なら、待ちと点数を出す', () => {
    const a = analyzePosition(pos('2m2m4m5m5m2p3p4p5p6p7p7s8s9s'))
    expect(a.best).toEqual(parseKinds('5m'))
    expect(a.waits.map((w) => w.kind)).toEqual(parseKinds('3m6m'))
    // 平和（ダマで1翻）、リーチで2翻
    expect(a.waits[0].dama).toBe('1000点')
    expect(a.waits[0].riichi).toBe('2000点')
    expect(a.lines.join('')).toContain('待ちは サンワン（残り4枚）・ローワン（残り4枚）')
  })

  it('役がないテンパイは、リーチが必要と説明する', () => {
    const a = analyzePosition(pos('1m2m3m5m7m4p5p6p7s8s9s9p9p北'))
    expect(a.best).toEqual(parseKinds('北'))
    expect(a.waits[0].dama).toBeNull()
    expect(a.lines.join('')).toContain('リーチが必要')
  })

  it('13枚（ツモ前）なら、今のシャンテン数と有効牌を出す', () => {
    const a = analyzePosition(pos('3m4m7m8m9m1p3p6p7p8p6s7s8s'))
    expect(a.mode).toBe('wait')
    expect(a.now?.shanten).toBe(1)
    expect(a.lines[0]).toContain('1シャンテン')
  })

  it('副露があっても分析できる', () => {
    const a = analyzePosition(pos('6m6m3p4p5p6p7p2s3s4s8s', { melds: [{ t: 'chi', k: '345m' }] }))
    expect(a.ok).toBe(true)
    expect(a.best).toEqual(parseKinds('8s'))
    expect(a.waits.map((w) => w.kind)).toEqual(parseKinds('2p5p8p'))
  })

  it('ドラ表示牌を見えている牌として数える', () => {
    const a = analyzePosition(pos('2m2m4m5m5m2p3p4p5p6p7p7s8s9s', { doraIndicators: parseKinds('3m') }))
    expect(a.waits.find((w) => w.kind === parseKinds('3m')[0])?.remaining).toBe(3)
  })

  it('枚数がおかしい・同じ牌が5枚あるときはエラー', () => {
    expect(validate(pos('1m2m3m'))).toContain('13枚か14枚')
    expect(validate(pos('1m1m1m1m1m2m3m4m5m6m7m8m9m'))).toContain('5枚以上')
  })

  it('赤5は 0 で表す', () => {
    expect(tilesToString(parseTiles('0p5p東'))).toBe('0p5p東')
  })
})
