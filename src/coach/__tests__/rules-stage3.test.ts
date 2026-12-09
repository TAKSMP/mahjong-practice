import { describe, expect, it } from 'vitest'
import { runCoach, runRules } from '../engine'
import { buildView, makeContext } from '../view'
import { getCallOptions } from '../../engine/game'
import { evaluateWin } from '../../engine/yaku'
import { parseKinds } from '../../engine/tiles'
import { winInputFor } from '../win'
import { stateWith } from './fixture'

import type { CoachMatch } from '../types'
const find = (ms: CoachMatch[], rule: string) => ms.find((m) => m.ruleId === rule)
const text = (m: { reason: { text: string }; explain: { text: string }[]; caution?: { text: string }[]; numbers?: { text: string }[]; why?: { text: string }[] }) =>
  [m.reason, ...m.explain, ...(m.caution ?? []), ...(m.numbers ?? []), ...(m.why ?? [])].map((l) => l.text).join('\n')

describe('【10】フリテン（一覧の回帰テスト）', () => {
  it('待ち258、自分の捨て牌2：すべての待ちでロン不可。役があればツモ可', () => {
    const s = stateWith('34567m123p456p東東', { myDiscards: '2m' })
    const m = find(runCoach(s, 'tenpai'), 'furiten.state')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-10-001', 'MJ-10-002', 'MJ-10-003', 'MJ-10-008']))
    const t = text(m)
    expect(t).toContain('すべての待ちでロンできません')
    expect(t).toContain('ツモなら和了れます')
  })
  it('鳴かれた自分の捨て牌も履歴に含む', () => {
    const s = stateWith('34567m123p456p東東', { myDiscards: '5m' })
    s.players[0].discards[0].calledBy = 1
    expect(find(runCoach(s, 'tenpai'), 'furiten.state')!.catalogIds).toContain('MJ-10-001')
  })
  it('見逃し（同巡内フリテン・リーチ後）', () => {
    const s = stateWith('34567m123p456p東東')
    s.players[0].furitenTemp = true
    expect(find(runCoach(s, 'tenpai'), 'furiten.state')!.catalogIds).toContain('MJ-10-004')
    s.players[0].riichi = true
    s.players[0].furitenRiichi = true
    expect(find(runCoach(s, 'tenpai'), 'furiten.state')!.catalogIds).toContain('MJ-10-005')
  })
  it('フリテンでなければ警告しない', () => {
    expect(runCoach(stateWith('123m456p789s東東45s'), 'tenpai').find((m) => m.ruleId === 'furiten.state')).toBeUndefined()
  })
})

describe('【06】手役・打点', () => {
  it('役なしドラ3はロン不可（鳴いた手）', () => {
    const s = stateWith('456m999s東東78p', { dora: '8s', myMelds: [{ type: 'chi', tiles: '123p', from: 3 }] })
    const m = find(runCoach(s, 'tenpai'), 'yaku.tenpai')!
    expect(m.title).toBe('役のないテンパイ')
    expect(text(m)).toContain('ドラが3枚あっても')
  })
  it('役牌＋ドラ2は3翻（MJ-06-015）', () => {
    const s = stateWith('白白白456m789s23p55p', { dora: '4p' })
    const m = find(runCoach(s, 'tenpai'), 'yaku.tenpai')!
    expect(m.catalogIds).toContain('MJ-06-015')
    expect(text(m)).toMatch(/役牌.*ドラ2 → 3翻/)
  })
  it('リーチ＋平和＋タンヤオ（MJ-06-012）と平和の待ち（MJ-07-001）', () => {
    const s = stateWith('234m456p678s3455s', { dora: '北' })
    const m = find(runCoach(s, 'tenpai'), 'yaku.tenpai')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-06-001', 'MJ-06-012', 'MJ-07-001']))
  })
  it('七対子＋ドラ2：4翻25符 子6400（MJ-06-017）', () => {
    const s = stateWith('1155m2299p3377s東', { dora: '6s' })
    s.dealer = 1
    const m = find(runCoach(s, 'tenpai'), 'yaku.tenpai')!
    expect(m.catalogIds).toContain('MJ-06-017')
    expect(text(m)).toContain('4翻25符')
    expect(text(m)).toContain('6400点')
  })
  it('七対子で4枚使いは2対子にできない（MJ-07-003）', () => {
    const s = stateWith('1111m22p33p44s55s東')
    expect(find(runCoach(s, 'manual'), 'yaku.chiitoiShape')!.catalogIds).toContain('MJ-07-003')
  })
})

describe('【18】点数・符', () => {
  it('平和ロン2翻30符 子2000点（MJ-18-008 / 07-002）とエンジンの点数移動の照合', () => {
    const s = stateWith('234m456p678s3455s', { dora: '北' })
    s.dealer = 1
    const v = buildView(s)
    const closed = v.handKinds
    const r = evaluateWin(winInputFor(v, closed, parseKinds('2s')[0], false))!
    expect(r.fu).toBe(30)
    v.result = {
      type: 'win',
      title: 'ロン',
      wins: [{ winner: 0, from: 1, tileKind: parseKinds('2s')[0], handKinds: closed, melds: [], result: r, winnerIsDealer: false }],
      tenpai: [true, false, false, false],
      scoreDelta: [2000, -2000, 0, 0],
      scoresBefore: [25000, 25000, 25000, 25000],
      nagashi: [],
    }
    const m = find(runRules(makeContext(v, 'win')), 'points.win')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-18-001', 'MJ-18-007', 'MJ-18-008', 'MJ-07-002']))
    expect(text(m)).toContain('一致しています')
  })
  it('流局のノーテン罰符（MJ-18-015）', () => {
    const v = buildView(stateWith('123m456p789s東東45s'))
    v.result = { type: 'draw', title: '流局', wins: [], tenpai: [true, true, false, false], scoreDelta: [1500, 1500, -1500, -1500], scoresBefore: [25000, 25000, 25000, 25000], nagashi: [] }
    const m = find(runRules(makeContext(v, 'draw-game')), 'points.draw')!
    expect(text(m)).toContain('2人テンパイ：テンパイ者が1500点ずつ')
  })
})

describe('【08】鳴き', () => {
  const chance = (hand: string, tile: string, from = 3, opts: Parameters<typeof stateWith>[1] = {}) => {
    const s = stateWith(hand, opts)
    s.players[0].drawn = null
    const k = parseKinds(tile)[0]
    const t = [k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3].find((x) => !s.players[0].hand.includes(x) && !s.players.some((p) => p.discards.some((d) => d.tile === x)))!
    s.players[from].discards.push({ tile: t, tsumogiri: false, riichi: false, calledBy: null, seq: 50 })
    const o = getCallOptions(s, 0, t, from, false)
    s.phase = { type: 'response', tile: t, from, kakan: false, options: [o, null, null, null], responses: [null, null, null, null] }
    return s
  }
  it('役牌のポンは役が残る／門前を失う（08-001 / 008）', () => {
    const m = find(runCoach(chance('白白23m567p234s東南北', '白'), 'callChance'), 'call.chance')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-08-001', 'MJ-08-008']))
    expect(m.catalogIds).not.toContain('MJ-08-002')
  })
  it('役のなくなる鳴きは警告（08-002）', () => {
    const m = find(runCoach(chance('99m23m567p234s東南北西', '9m'), 'callChance'), 'call.chance')!
    expect(m.catalogIds).toContain('MJ-08-002')
  })
  it('嵌張をチーで解消（08-005）', () => {
    const m = find(runCoach(chance('13m567p234s789s東南', '2m', 3), 'callChance'), 'call.chance')!
    expect(text(m)).toContain('嵌張')
    expect(m.catalogIds).toContain('MJ-08-005')
  })
})

describe('【09】リーチ判断', () => {
  it('先制の良形テンパイ（09-001）と条件の確認（09-011）', () => {
    const s = stateWith('123m456p789s東東45s9m')
    const m = find(runCoach(s, 'draw'), 'riichi.judge')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-09-001', 'MJ-09-004', 'MJ-09-011']))
    expect(text(m)).toContain('供託1000点')
  })
  it('愚形は比較（09-002）、他家リーチ中は追っかけ（09-009）', () => {
    const s = stateWith('123m456p789s東東46s9m', { riichi: [2] })
    const m = find(runCoach(s, 'draw'), 'riichi.judge')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-09-002', 'MJ-09-009']))
  })
})

describe('【08】カン', () => {
  it('暗槓できるとき（08-010）', () => {
    const s = stateWith('1111m456p789s東東45s')
    expect(find(runCoach(s, 'draw'), 'call.kan')!.catalogIds).toContain('MJ-08-010')
  })
})
