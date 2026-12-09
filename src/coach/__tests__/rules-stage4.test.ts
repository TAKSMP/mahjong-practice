import { describe, expect, it } from 'vitest'
import { runCoach } from '../engine'
import { buildView } from '../view'
import { genbutsuKinds, sequenceChance, sujiState } from '../defense'
import { parseKinds } from '../../engine/tiles'
import type { CoachMatch } from '../types'
import { stateWith } from './fixture'

const K = (s: string) => parseKinds(s)[0]
const find = (ms: CoachMatch[], id: string) => ms.find((m) => m.ruleId === id)
const text = (m: CoachMatch) => [m.reason, ...m.explain, ...(m.caution ?? [])].map((l) => l.text).join('\n')

describe('【11】スジ（一覧の回帰テスト）', () => {
  it('相手の現物4m：1m・7mの両面待ちだけを否定する', () => {
    const g = new Set([K('4m')])
    expect(sujiState(K('1m'), g).state).toBe('スジ')
    // 7 の両面は 56 の形だけ（89 は辺張）なので、4が現物なら 7 もスジ
    expect(sujiState(K('7m'), g).state).toBe('スジ')
    // 4 が現物でも、5・6 の両面は残る
    expect(sujiState(K('5m'), g).state).not.toBe('スジ')
    expect(sujiState(K('2m'), g).state).toBe('無スジ')
    expect(sujiState(K('4m'), g).state).toBe('現物')
  })
  it('1・7が現物なら4は両スジ（中スジ）', () => {
    expect(sujiState(K('4p'), new Set([K('1p'), K('7p')])).state).toBe('両スジ')
  })
  it('無スジ：1・2・3・7・8・9は1方向、4・5・6は2方向', () => {
    const g = new Set<number>()
    expect(sujiState(K('3s'), g).state).toBe('無スジ')
    expect(sujiState(K('5s'), g).state).toBe('両無スジ')
  })
  it('リーチ中の解説：現物はロンなし、スジは両面だけ（11-006）', () => {
    const s = stateWith('1m7m2p5p東白23s567s99s', { riichi: [1], otherDiscards: ['4m9p北'] })
    const ms = runCoach(s, 'otherRiichi')
    const suji = find(ms, 'def.suji')!
    expect(suji.catalogIds).toEqual(expect.arrayContaining(['MJ-11-002', 'MJ-11-006', 'MJ-11-007']))
    expect(text(suji)).toContain('1萬：スジ')
  })
})

describe('【12】壁（一覧の回帰テスト）', () => {
  it('3mが4枚見え：1m・2mの順子待ちを否定。単騎などは残る', () => {
    const s = stateWith('1m2m4p5p東白23s567s99s', { riichi: [1], otherDiscards: ['3m3m', '3m3m'] })
    const v = buildView(s)
    expect(sequenceChance(v, K('1m')).noChance).toBe(true)
    expect(sequenceChance(v, K('2m')).noChance).toBe(true)
    const m = find(runCoach(s, 'otherRiichi'), 'def.kabe')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-12-001', 'MJ-12-002', 'MJ-12-009']))
    expect(text(m)).toContain('単騎・シャンポン・国士無双の待ちは否定しません')
  })
  it('3枚見えはワンチャンス', () => {
    const s = stateWith('1m2p5p東白23s567s99s8p', { riichi: [1], otherDiscards: ['2m2m', '2m'] })
    expect(sequenceChance(buildView(s), K('1m')).oneChance || sequenceChance(buildView(s), K('1m')).noChance).toBe(true)
  })
})

describe('【13】現物（一覧の回帰テスト）', () => {
  it('2軒リーチ：片方への現物だけでは共通安全としない', () => {
    const s = stateWith('1m7m2p5p東白23s567s99s', { riichi: [1, 2], otherDiscards: ['1m9p北', '7m9s南'] })
    const v = buildView(s)
    expect(genbutsuKinds(v, 1).has(K('1m'))).toBe(true)
    expect(genbutsuKinds(v, 2).has(K('1m'))).toBe(false)
    const m = find(runCoach(s, 'otherRiichi'), 'def.genbutsu')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-13-003', 'MJ-13-004']))
    // 対面の捨て牌（7m）は下家のリーチ後なので両者に通っている。1m は下家だけの現物
    expect(text(m)).toContain('全員に共通の現物：7萬')
  })
  it('リーチ後に他家が切って通った牌は現物（13-002）', () => {
    const s = stateWith('1m7m2p5p東白23s567s99s', { riichi: [1], otherDiscards: ['9p北', '2p'] })
    // 対面の 2p はリーチ宣言（下家の最後の捨て牌）より後に切られた
    s.players[2].discards[0].seq = 99
    const m = find(runCoach(s, 'otherRiichi'), 'def.genbutsu')!
    expect(m.catalogIds).toContain('MJ-13-002')
  })
  it('字牌：ほかに3枚見えなら国士の単騎だけ、2枚見えならシャンポンなし', () => {
    const s = stateWith('1m7m2p5p東白23s567s99s', { riichi: [2], otherDiscards: ['東東', '9p北', '東白白'] })
    // すべてリーチ宣言より前に切られた牌にする（対面への現物にはならない）
    s.players[2].discards[1].seq = 1000
    const m = find(runCoach(s, 'otherRiichi'), 'def.honor')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-13-005', 'MJ-13-006', 'MJ-13-007']))
  })
})

describe('【14】【16】【15】危険牌・残りスジ・ベタオリ', () => {
  it('両無スジ4〜6を警戒（14-001）', () => {
    const s = stateWith('5m7m2p9p東白23s567s99s', { riichi: [1], otherDiscards: ['1p北'] })
    expect(find(runCoach(s, 'otherRiichi'), 'def.danger')!.catalogIds).toContain('MJ-14-001')
  })
  it('残りスジ：現物がなければ18本、4mが現物なら14と47を除外して16本', () => {
    const none = stateWith('1m7m2p5p東白23s567s99s', { riichi: [1], otherDiscards: ['北'] })
    expect(find(runCoach(none, 'otherRiichi'), 'def.remain')!.title).toBe('残りスジ 18本')
    const four = stateWith('1m7m2p5p東白23s567s99s', { riichi: [1], otherDiscards: ['4m北'] })
    expect(find(runCoach(four, 'otherRiichi'), 'def.remain')!.title).toBe('残りスジ 16本')
  })
  it('2シャンテン以上でリーチを受けたら、降りる手順を示す（現物の枚数＝しのげる巡数）', () => {
    const s = stateWith('1m7m2p5p東白23s59s9p北中4m', { riichi: [1], otherDiscards: ['北東'] })
    const m = find(runCoach(s, 'draw'), 'def.betaori')!
    expect(m.catalogIds).toEqual(expect.arrayContaining(['MJ-15-014', 'MJ-15-017', 'MJ-15-018']))
    expect(text(m)).toContain('全リーチ者の現物')
  })
  it('自分がリーチ中は守備の解説を出さない', () => {
    const s = stateWith('123m456p789s東東45s', { riichi: [1], otherDiscards: ['北'] })
    s.players[0].riichi = true
    expect(runCoach(s, 'otherRiichi').filter((m) => m.ruleId.startsWith('def.'))).toEqual([])
  })
})
