import { describe, expect, it } from 'vitest'
import { runCoach, runRules } from '../engine'
import { buildView, makeContext } from '../view'
import { evaluateWin } from '../../engine/yaku'
import { parseKinds } from '../../engine/tiles'
import { winInputFor } from '../win'
import { rankIn } from '../standing'
import type { CoachMatch } from '../types'
import { stateWith } from './fixture'

const find = (ms: CoachMatch[], id: string) => ms.find((m) => m.ruleId === id)
const text = (m: CoachMatch) => [m.reason, ...m.explain, ...(m.caution ?? []), ...(m.numbers ?? []), ...(m.compare ?? []), ...(m.why ?? [])].map((l) => l.text).join('\n')
const H = 'xx' // 手牌は他のテストで使う
void H

describe('【14】捨て牌読み・手出しツモ切り', () => {
  it('2色が多く、残り1色が出ない → 染め手の可能性（14-004）', () => {
    const s = stateWith('123m456p789s東東45s', { otherDiscards: ['1m2m3m4p5p6p7m'] })
    const m = find(runCoach(s, 'manual'), 'read.river')!
    expect(m.catalogIds).toContain('MJ-14-004')
    expect(text(m)).toContain('索子（と字牌）の染め手')
  })
  it('序盤に1・9・字牌が多い → タンヤオ寄り（14-005）／中張牌ばかり → 14-006', () => {
    const a = stateWith('123m456p789s東東45s', { otherDiscards: ['1m9p東南1s白'] })
    expect(find(runCoach(a, 'manual'), 'read.river')!.catalogIds).toContain('MJ-14-005')
    const b = stateWith('123m456p789s東東45s', { otherDiscards: ['3m4p5s6m7p4s'] })
    expect(find(runCoach(b, 'manual'), 'read.river')!.catalogIds).toContain('MJ-14-006')
  })
  it('9枚以上で1・9・字牌がほとんど出ない（14-007）', () => {
    const s = stateWith('123m456p789s東東45s', { otherDiscards: ['2m3m4m5p6p7p3s4s5s'] })
    expect(find(runCoach(s, 'manual'), 'read.river')!.catalogIds).toContain('MJ-14-007')
  })
  it('手出し2枚が隣り合う → 両面ターツ落とし（14-008）。手出しの根拠を明示（14-018）', () => {
    const s = stateWith('123m456p789s東東45s', { otherDiscards: ['9s5m6m'] })
    const m = find(runCoach(s, 'manual'), 'read.river')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-14-008', 'MJ-14-018']))
    expect(text(m)).toContain('両面ターツ')
    expect(text(m)).toContain('暗く表示')
  })
  it('ツモ切りだけの場合は手出しの読みをしない（14-008 は出ない）', () => {
    const s = stateWith('123m456p789s東東45s', { otherDiscards: ['9s5m6m'] })
    s.players[1].discards.forEach((d) => (d.tsumogiri = true))
    const m = find(runCoach(s, 'manual'), 'read.river')
    expect(m?.catalogIds ?? []).not.toContain('MJ-14-008')
  })
  it('ツモ切りが3回続く（14-014）／ツモ切りのあとの手出し（14-015）', () => {
    const a = stateWith('123m456p789s東東45s', { otherDiscards: ['9s1m2p3s4m5p6s'] })
    a.players[1].discards.forEach((d, i) => (d.tsumogiri = i >= 4))
    expect(find(runCoach(a, 'manual'), 'read.river')!.catalogIds).toContain('MJ-14-014')
    const b = stateWith('123m456p789s東東45s', { otherDiscards: ['9s1m2p3s4m5p6s'] })
    b.players[1].discards.forEach((d, i) => (d.tsumogiri = i >= 3 && i <= 5))
    expect(find(runCoach(b, 'manual'), 'read.river')!.catalogIds).toContain('MJ-14-015')
  })
  it('リーチ宣言牌のツモ切り／手出し（14-016）', () => {
    const s = stateWith('123m456p789s東東45s', { riichi: [1], otherDiscards: ['9s1m2p3s'] })
    s.players[1].discards[3].tsumogiri = true
    const m = find(runCoach(s, 'otherRiichi'), 'read.river')!
    expect(m.catalogIds).toContain('MJ-14-016')
    expect(text(m)).toContain('以前からテンパイしていた可能性')
  })
  it('副露：役牌のポンは1翻の下限、3副露はテンパイ警戒（14-010/011/012）', () => {
    const s = stateWith('123m456p789s東東45s', { otherDiscards: ['9s1m2p3s'] })
    const t = (k: string) => parseKinds(k)[0] * 4
    s.players[1].melds = [
      { type: 'pon', tiles: [t('白'), t('白') + 1, t('白') + 2], from: 0 } as never,
      { type: 'pon', tiles: [t('3p'), t('3p') + 1, t('3p') + 2], from: 0 } as never,
      { type: 'pon', tiles: [t('7s'), t('7s') + 1, t('7s') + 2], from: 0 } as never,
    ]
    const m = find(runCoach(s, 'otherCall'), 'read.river')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-14-010', 'MJ-14-011', 'MJ-14-012', 'MJ-14-017']))
    expect(text(m)).toContain('下限は1翻')
    expect(text(m)).toContain('対々和')
  })
})

describe('【15】押し引き', () => {
  // 456p678s234m 56m 33p：タンヤオ、ドラ3pで3翻（良形47m待ち）。北を引いた局面
  const tenpai = () => stateWith('234m456p678s56m33p北', { dora: '2p', riichi: [1], otherDiscards: ['9s北'] })
  it('子3900点以上の良形テンパイは押し候補（15-002）。安全牌でテンパイ維持（15-003）', () => {
    const m = find(runCoach(tenpai(), 'draw'), 'push.judge')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-15-001', 'MJ-15-002', 'MJ-15-011']))
    expect(text(m)).toContain('押し候補')
    expect(text(m)).toContain('断定するものではありません')
  })
  it('現物の北でテンパイを維持（15-003）', () => {
    const s = stateWith('234m456p678s56m33p北', { dora: '2p', riichi: [1], otherDiscards: ['北'] })
    // リーチ者（下家）の現物は北。北切りでテンパイ維持
    const m = find(runCoach(s, 'draw'), 'push.judge')!
    expect(m.catalogIds).toContain('MJ-15-003')
    expect(text(m)).toContain('安全牌でテンパイを維持できる打牌：北切り')
  })
  it('安手の2シャンテン以上は降り候補（15-004）。回し打ちの比較（15-010）', () => {
    const s = stateWith('1m3m5m2p4p8p3s7s1p東西北中白', { riichi: [1], otherDiscards: ['北'] })
    const m = find(runCoach(s, 'draw'), 'push.judge')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-15-004']))
    expect(text(m)).toContain('降り候補')
  })
  it('2軒リーチにノーテン（15-005）', () => {
    const s = stateWith('1m3m5m2p4p8p3s7s1p東西北中白', { riichi: [1, 2], otherDiscards: ['北', '西'] })
    expect(find(runCoach(s, 'draw'), 'push.judge')!.catalogIds).toContain('MJ-15-005')
  })
  it('トップ目・放銃でラス転落の守備材料（15-007）／放銃の失点（15-009）', () => {
    const s = stateWith('234m456p678s56m33p北', { dora: '2p', riichi: [1], otherDiscards: ['9s'] })
    s.players[0].score = 26000
    s.players[1].score = 25000
    s.players[2].score = 25000
    s.players[3].score = 24000
    const m = find(runCoach(s, 'draw'), 'push.judge')!
    expect(m.catalogIds).toContain('MJ-15-009')
    expect(text(m)).toContain('子の満貫なら8000点')
  })
  it('リーチ者がいなければ押し引きは出ない／自分がリーチ中も出ない', () => {
    expect(find(runCoach(stateWith('234m456p678s56m33p北'), 'draw'), 'push.judge')).toBeUndefined()
    const s = tenpai()
    s.players[0].riichi = true
    expect(find(runCoach(s, 'draw'), 'push.judge')).toBeUndefined()
  })
  it('安手の1シャンテンで危険牌を選ぶと警告（15-012・15-011）', () => {
    const s = stateWith('1m3m5m2p4p8p3s7s1p東西北中白', { riichi: [1], otherDiscards: ['9s'] })
    const t = parseKinds('5m')[0] * 4
    const m = find(runCoach(s, 'select', { tile: s.players[0].hand.find((x) => x >> 2 === parseKinds('5m')[0]) ?? t }), 'push.select')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-15-012', 'MJ-15-011']))
  })
})

describe('【16】単騎待ちの選択', () => {
  it('単騎の候補を、残り枚数・出やすさとともに比べる（16-004〜006）', () => {
    const s = stateWith('234m456p789s東東東5m白')
    const m = find(runCoach(s, 'draw'), 'tanki.choice')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-16-004', 'MJ-16-006']))
    expect(text(m)).toContain('5萬切り')
    expect(text(m)).toContain('白単騎')
  })
  it('七対子のテンパイ（16-007）', () => {
    const s = stateWith('11m33p55s77s東東白白9m北')
    const m = find(runCoach(s, 'draw'), 'tanki.choice')!
    expect(m.catalogIds).toContain('MJ-16-007')
  })
})

describe('【19】順位・オーラス', () => {
  it('順位の同点は最初の親に近い席が上（エンジンと一致）', () => {
    expect(rankIn([25000, 25000, 25000, 25000], 0)).toEqual([1, 2, 3, 4])
    expect(rankIn([25000, 25000, 25000, 25000], 2)).toEqual([3, 4, 1, 2])
  })
  it('局開始：東場の方針・残りの親番（19-004/006）', () => {
    const s = stateWith('123m456p789s東東45s')
    const m = find(runCoach(s, 'deal'), 'rank.start')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-19-004', 'MJ-19-006']))
  })
  it('オーラス：ラス目が3位に上がる条件（本場・供託込みの計算と一致）', () => {
    const s = stateWith('123m456p789s東東45s')
    s.startDealer = 0
    s.roundWind = 1
    s.dealer = 3
    s.players[0].score = 20000
    s.players[1].score = 30000
    s.players[2].score = 25000
    s.players[3].score = 25000
    const m = find(runCoach(s, 'allLast'), 'rank.allLast')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-19-008', 'MJ-19-009', 'MJ-19-010', 'MJ-19-012', 'MJ-19-013']))
    const t = text(m)
    // 下家のロン：20000+5200=25200 > 25000（3位）。3翻40符5200点が最小
    expect(t).toContain('下家からのロン（直撃）：3翻40符（5200点）以上')
    expect(t).toContain('ツモ')
    expect(t).toContain('同点は最初の親に近い席が上位')
  })
  it('供託と本場を含めて計算する（19-011）', () => {
    const s = stateWith('123m456p789s東東45s')
    s.startDealer = 0
    s.roundWind = 1
    s.dealer = 3
    s.honba = 2
    s.riichiSticks = 2
    s.players[0].score = 23000
    s.players[1].score = 30000
    s.players[2].score = 25000
    s.players[3].score = 22000
    const m = find(runCoach(s, 'allLast'), 'rank.allLast')!
    expect(m.catalogIds).toContain('MJ-19-011')
  })
  it('オーラスでなければ出ない', () => {
    expect(find(runCoach(stateWith('123m456p789s東東45s'), 'allLast'), 'rank.allLast')).toBeUndefined()
  })
  it('和了による点差の縮み方（19-001/002）', () => {
    const s = stateWith('234m456p678s3455s', { dora: '北' })
    const v = buildView(s)
    const r = evaluateWin(winInputFor(v, v.handKinds, parseKinds('2s')[0], false))!
    v.result = { type: 'win', title: 'ロン', wins: [{ winner: 0, from: 1, tileKind: parseKinds('2s')[0], handKinds: v.handKinds, melds: [], result: r, winnerIsDealer: false }], tenpai: [true, false, false, false], scoreDelta: [2000, -2000, 0, 0], scoresBefore: [25000, 25000, 25000, 25000], nagashi: [] }
    const m = find(runRules(makeContext(v, 'win')), 'rank.win')!
    expect(m.catalogIds).toContain('MJ-19-001')
    expect(text(m)).toContain('下家との点差：+0 → +4000')
  })
  it('放銃：その時点で見えていた情報で振り返る（19-015/016）', () => {
    const s = stateWith('234m456p678s3455s')
    const v = buildView(s)
    const r = evaluateWin(winInputFor(v, v.handKinds, parseKinds('2s')[0], false))!
    v.result = { type: 'win', title: 'ロン', wins: [{ winner: 1, from: 0, tileKind: parseKinds('2s')[0], handKinds: v.handKinds, melds: [], result: r, winnerIsDealer: false }], tenpai: [false, true, false, false], scoreDelta: [-2000, 2000, 0, 0], scoresBefore: [25000, 25000, 25000, 25000], nagashi: [] }
    const m = find(runRules(makeContext(v, 'win')), 'rank.win')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-19-015', 'MJ-19-016']))
  })
  it('対局終了：最終順位と復習の観点（19-014）', () => {
    const m = find(runCoach(stateWith('123m456p789s東東45s'), 'gameEnd'), 'rank.end')!
    expect(m.catalogIds).toContain('MJ-19-014')
  })
})
