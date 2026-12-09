import { describe, expect, it } from 'vitest'
import { runCoach } from '../engine'
import { buildView } from '../view'
import { afterDiscard, stateWith, T } from './fixture'
import { parseKinds } from '../../engine/tiles'

const ids = (ms: { ruleId: string }[]) => ms.map((m) => m.ruleId)

describe('見える情報だけを使う', () => {
  it('他家の手牌・山は view に入らない', () => {
    const s = stateWith('123m456p789s東東45s9m')
    const v = buildView(s)
    const json = JSON.stringify(v)
    expect(json).not.toContain('"hand":[' + s.players[1].hand.join(','))
    expect(Object.keys(v.players[1])).not.toContain('hand')
    expect(Object.keys(v)).not.toContain('wall')
    // 他家の手牌の牌は見えている枚数に入らない
    const otherKind = s.players[1].hand[0] >> 2
    const mine = s.players[0].hand.filter((t) => t >> 2 === otherKind).length
    expect(v.visible[otherKind]).toBe(mine + v.doraIndicators.filter((k) => k === otherKind).length)
  })
})

describe('牌効率（ツモ時）', () => {
  it('テンパイに取る打牌を推奨する', () => {
    const s = stateWith('123m456p789s東東45s9m')
    const m = runCoach(s, 'draw').find((x) => x.ruleId === 'eff.shanten')!
    expect(m.recommend!.text).toContain('9萬')
    expect(m.highlights[0].kinds).toEqual(parseKinds('9m'))
  })
  it('七対子のほうが近い手は七対子に触れる', () => {
    const s = stateWith('1155m2299p3377s東西')
    const m = runCoach(s, 'draw').find((x) => x.ruleId === 'eff.shanten')!
    expect(m.explain.map((l) => l.text).join()).toContain('七対子')
  })
})

describe('受け入れ枚数（打牌時）', () => {
  it('雀頭を崩してシャンテン戻し → 誤答（ミス）として記録', () => {
    const s = stateWith('123m456p789s東東45s9m')
    const { before, tile } = afterDiscard(s, '東')
    const m = runCoach(s, 'discard', { tile, handBefore: before }).find((x) => x.ruleId === 'eff.accept')!
    expect(m.title).toBe('シャンテン戻しに注意')
    expect(m.assess).toBe('mistake')
  })
  it('最善の打牌は「良い」として記録し、ポップアップは出さない（重要度0）', () => {
    const s = stateWith('123m456p789s東東45s9m')
    const { before, tile } = afterDiscard(s, '9m')
    const m = runCoach(s, 'discard', { tile, handBefore: before }).find((x) => x.ruleId === 'eff.accept')!
    expect(m.assess).toBe('good')
    expect(m.importance).toBe(0)
  })
  it('受け入れが同じくらいの別の打牌は誤答にしない', () => {
    // 1萬と9萬はどちらも孤立牌で、受け入れはほぼ同じ
    const s = stateWith('1m9m23p56p789s東東46s8s')
    const { before, tile } = afterDiscard(s, '1m')
    const m = runCoach(s, 'discard', { tile, handBefore: before }).find((x) => x.ruleId === 'eff.accept')!
    expect(m.assess === 'good' || m.assess === 'acceptable').toBe(true)
  })
  it('他家リーチ中に受け入れを落としても誤答にしない（守備の可能性）', () => {
    const s = stateWith('123m456p789s東東45s9m', { riichi: [1] })
    const { before, tile } = afterDiscard(s, '東')
    const m = runCoach(s, 'discard', { tile, handBefore: before }).find((x) => x.ruleId === 'eff.accept')!
    expect(m.assess).toBe('acceptable')
  })
})

describe('5ブロック理論・ターツ選択', () => {
  it('ブロックが6つで浮き牌がない → 弱い搭子を外す提案', () => {
    const s = stateWith('12m46m23p99s345s678s')
    const ms = runCoach(s, 'draw')
    expect(ids(ms)).toContain('eff.fiveblock')
    const m = ms.find((x) => x.ruleId === 'eff.fiveblock')!
    expect(m.title).toContain('多すぎる')
    // 外すのは 辺張12萬 か 嵌張46萬
    const rec = m.highlights.find((h) => h.role === 'recommend')!.kinds!
    expect(rec.every((k) => parseKinds('1m2m4m6m').includes(k))).toBe(true)
  })
  it('浮き牌があるときは「ブロック過多」を出さない', () => {
    const s = stateWith('12m46m23p99s345s67s北')
    expect(runCoach(s, 'draw').find((x) => x.ruleId === 'eff.fiveblock' && x.title.includes('多すぎる'))).toBeUndefined()
  })
  it('ターツ選択：外す候補を受け入れ枚数で比べる', () => {
    const s = stateWith('12m46m23p99s345s678s')
    const m = runCoach(s, 'draw').find((x) => x.ruleId === 'eff.taatsu')!
    expect(m).toBeTruthy()
    expect(m.explain.length).toBeGreaterThanOrEqual(2)
  })
})

describe('孤立牌の価値', () => {
  it('くっつきやすい孤立牌を先に切ると、字牌から切る提案', () => {
    const s = stateWith('123m56s78p99s北9m4p西2s')
    const { before, tile } = afterDiscard(s, '4p')
    const m = runCoach(s, 'discard', { tile, handBefore: before }).find((x) => x.ruleId === 'eff.isolated')
    expect(m).toBeTruthy()
    expect(m!.assess).toBe('acceptable')
    const rec = m!.highlights[0].kinds![0]
    expect(parseKinds('北西9m2s')).toContain(rec)
  })
})

describe('複合形・一向聴・待ち', () => {
  it('リャンカン形：135萬 → 2萬・4萬で順子', () => {
    const s = stateWith('135m456p789s東東西北東')
    const { before, tile } = afterDiscard(s, '東')
    void before
    void tile
    // 東を3枚→2枚にして13枚：135m456p789s東東西北
    const m = runCoach(s, 'discard').find((x) => x.title === 'リャンカン形')!
    expect(m.category).toBe('リャンカン形・四連形・中ぶくれ形')
    const text = m.explain.map((l) => l.text).join('\n')
    expect(text).toContain('2萬')
    expect(text).toContain('4萬')
    expect(text).toContain('123')
  })
  it('つながった 1235萬 はリャンカン形と言わない', () => {
    const s = stateWith('1235m456p789s東東西')
    expect(runCoach(s, 'discard').find((x) => x.title === 'リャンカン形')).toBeUndefined()
  })
  it('一向聴の形を分類する', () => {
    const s = stateWith('23m456p789s東東57s9p')
    const m = runCoach(s, 'discard').find((x) => x.ruleId === 'eff.iishanten')!
    expect(m.title).toBe('両面・愚形の一向聴')
    expect(m.catalogIds).toContain('MJ-05-003')
    expect(m.numbers![0].text).toMatch(/受け入れ\d+種\d+枚/)
  })
  it('ノベタン待ち', () => {
    const s = stateWith('123m456p789s2345s')
    const m = runCoach(s, 'tenpai').find((x) => x.ruleId === 'eff.wait')!
    expect(m.title).toBe('テンパイ：ノベタン待ち')
  })
  it('フリテンの待ちは警告（重要度5）', () => {
    const s = stateWith('123m456p789s東東45s', { myDiscards: '6s' })
    const m = runCoach(s, 'tenpai').find((x) => x.ruleId === 'eff.wait')!
    expect(m.importance).toBe(5)
    expect(m.caution![0].basis).toBe('rule')
  })
  it('各解説に情報の確かさ（rule / calc / heuristic）がつく', () => {
    const s = stateWith('12m46m23p99s345s678s')
    for (const m of runCoach(s, 'draw')) {
      for (const l of [m.reason, ...m.explain, ...(m.caution ?? [])]) expect(['rule', 'calc', 'heuristic']).toContain(l.basis)
    }
  })
  void T
})
