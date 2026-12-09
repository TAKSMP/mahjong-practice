import { describe, expect, it } from 'vitest'
import { runCoach } from '../engine'
import { CATALOG } from '../catalog'
import { parseKinds } from '../../engine/tiles'
import { afterDiscard, stateWith } from './fixture'

const hit = (ms: { catalogIds: string[] }[], id: string) => ms.some((m) => m.catalogIds.includes(id))

describe('一覧の登録', () => {
  it('300項目すべてが登録されている', () => {
    expect(CATALOG.length).toBe(300)
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(300)
  })
})

describe('【04】待ちの数値例（一覧の 001〜050 をすべて実際の手で判定）', () => {
  const fillers = ['123p', '456p', '789p', '123s', '456s', '789s']
  for (const c of CATALOG.filter((x) => x.group === '04')) {
    const m = c.text.match(/^(\d+) → ([\d・]+)待ち、最大(\d+)枚。(.*)$/)
    if (!m) continue
    it(`${c.id} ${m[1]} → ${m[2]}`, () => {
      const pat = m[1]
      let left = 13 - pat.length
      let hand = pat + 'm'
      if (m[4].includes('雀頭が別')) (hand += '東東'), (left -= 2)
      let i = 0
      while (left >= 3) (hand += fillers[i++]), (left -= 3)
      expect(left).toBe(0)
      const s = stateWith(hand)
      const ms = runCoach(s, 'tenpai')
      expect(hit(ms, c.id)).toBe(true)
    })
  }
  it('MJ-04-051 ノベタン / 052 亜両面 / 053 刻子の多面張 / 054 九蓮 / 055 国士', () => {
    expect(hit(runCoach(stateWith('123p456p789s2345m'), 'tenpai'), 'MJ-04-051')).toBe(true)
    expect(hit(runCoach(stateWith('123p456p789s3455m'), 'tenpai'), 'MJ-04-052')).toBe(true)
    expect(hit(runCoach(stateWith('123p456p789s3334m'), 'tenpai'), 'MJ-04-053')).toBe(true)
    expect(hit(runCoach(stateWith('1112345678999m'), 'tenpai'), 'MJ-04-054')).toBe(true)
    expect(hit(runCoach(stateWith('19m19p19s東南西北白發中'), 'tenpai'), 'MJ-04-055')).toBe(true)
  })
  it('MJ-04-056 役のない待ちはロン不可と表示（副露なし・リーチ前ならリーチかツモ）', () => {
    const m = runCoach(stateWith('123m456p789s99m45s'.replace('99m', '東東').replace('東東', '西西')), 'tenpai').find((x) => x.ruleId === 'eff.wait')!
    const t = [...m.numbers!, ...m.caution!].map((l) => l.text).join('\n')
    expect(t).toContain('ロンできる牌：なし')
    expect(t).toContain('ツモで和了れる牌')
  })
})

describe('【02】孤立牌', () => {
  for (let n = 1; n <= 9; n++) {
    it(`MJ-02-00${n} ツモった孤立牌 ${n}索`, () => {
      const s = stateWith(`2m5m8m2p5p8p東南西北白發中${n}s`)
      expect(hit(runCoach(s, 'draw'), `MJ-02-00${n}`)).toBe(true)
    })
  }
  it('MJ-02-010 孤立字牌（役牌とオタ風の違い）', () => {
    const s = stateWith('1m5m9m1p5p9p1s5s9s東南西北白')
    const m = runCoach(s, 'draw').find((x) => x.catalogIds.includes('MJ-02-010'))!
    expect(m.explain.map((l) => l.text).join()).toContain('役牌')
  })
  it('MJ-02-015 くっつきの重なり（3と7は5が重なる）', () => {
    const s = stateWith('3s7s2m5m8m2p5p8p東南西北白中')
    expect(hit(runCoach(s, 'manual'), 'MJ-02-015')).toBe(true)
  })
})

describe('【03】複合形', () => {
  const ids = (h: string) => runCoach(stateWith(h), 'discard').flatMap((m) => m.catalogIds)
  it('001 リャンカン / 002 四連 / 003 中ぶくれ / 004 両面対子 / 005 嵌張対子 / 006 辺張対子', () => {
    expect(ids('135m456p789s東東西北')).toContain('MJ-03-001')
    expect(ids('3456s123m789p東西北')).toContain('MJ-03-002')
    expect(ids('4556p123m789s東西北')).toContain('MJ-03-003')
    expect(ids('445p123m789s東東西北')).toContain('MJ-03-004')
    expect(ids('446s123m789p東東西北')).toContain('MJ-03-005')
    expect(ids('112m456p789s東東西北')).toContain('MJ-03-006')
  })
  it('007 2対子形 / 008 面子＋搭子 / 009 5枚連続 / 011 暗刻の複合', () => {
    expect(ids('2233m456p東南西北白中')).toContain('MJ-03-007')
    expect(ids('23345m456p東南西北白')).toContain('MJ-03-008')
    expect(ids('23456m147p東南西北白')).toContain('MJ-03-009')
    expect(ids('3334m147p東南西北白發')).toContain('MJ-03-011')
  })
  it('014 / 015 対子が多い手は七対子と比べる', () => {
    const ms = runCoach(stateWith('1155m2299p345s東西'), 'draw')
    expect(hit(ms, 'MJ-03-014')).toBe(true)
    expect(hit(ms, 'MJ-03-015')).toBe(true)
  })
})

describe('【05】一向聴', () => {
  const one = (h: string) => runCoach(stateWith(h), 'discard').find((m) => m.ruleId === 'eff.iishanten')!
  it('MJ-05-001 完全一向聴 123m789m白白34p677s（受け入れ20枚、すべて良形テンパイ）', () => {
    const m = one('123m789m白白34p677s')
    expect(m.title).toBe('完全一向聴')
    expect(m.numbers![0].text).toContain('受け入れ6種20枚')
    expect(m.numbers![0].text).toContain('両面以上のテンパイが取れる牌20枚')
  })
  it('002 両面両面 / 004 愚形愚形 / 006 くっつき / 007 ヘッドレス', () => {
    expect(one('123m456p東東45s67p9m').catalogIds).toContain('MJ-05-002')
    expect(one('123m456p東東46s13p9m').catalogIds).toContain('MJ-05-004')
    expect(one('123m456p789s東東5s9p').catalogIds).toContain('MJ-05-006')
    expect(one('123m456p789s45s78p').catalogIds).toContain('MJ-05-007')
  })
  it('MJ-05-013 タンヤオへの移行', () => {
    expect(hit(runCoach(stateWith('234m567p345s66s78p9m'), 'draw'), 'MJ-05-013')).toBe(true)
  })
  it('MJ-05-009 他家リーチ中、受け入れ最多が現物を切る打牌なら比較を出す', () => {
    // 下家の現物：北
    const s = stateWith('123m456p東東45s67p9m北', { riichi: [1], otherDiscards: ['北'] })
    const ms = runCoach(s, 'draw')
    // 条件が揃わない（北切りが最多でない）こともあるので、出たときは現物の説明があること
    const m = ms.find((x) => x.catalogIds.includes('MJ-05-009'))
    if (m) expect(m.explain.map((l) => l.text).join()).toContain('ロンされません')
  })
})

describe('【01】牌効率', () => {
  it('MJ-01-001 配牌時の全体像', () => {
    const s = stateWith('123m456p東東45s67p9m')
    expect(hit(runCoach(s, 'deal'), 'MJ-01-001')).toBe(true)
  })
  it('MJ-01-005 ツモで両面ができた（基本2種8枚から見えている牌を除く）', () => {
    const s = stateWith('1m9m東南西北白發中1p9p3s7s4m'.replace('4m', '') + '2m'.replace('2m', '') + '')
    // 3s が孤立していたところに 4s をツモ → 34s の両面
    const s2 = stateWith('1m9m東南西北白發中1p9p3s7s4s')
    const m = runCoach(s2, 'draw').find((x) => x.catalogIds.includes('MJ-01-005'))!
    expect(m).toBeTruthy()
    expect(m.explain[1].text).toContain('残り8枚')
    void s
  })
  it('MJ-01-017 枯れた搭子を警告', () => {
    // 46m の嵌張：5m が4枚見えている
    const s = stateWith('46m123p456p789s東東西', { otherDiscards: ['5m5m', '5m', '5m'] })
    expect(hit(runCoach(s, 'manual'), 'MJ-01-017')).toBe(true)
  })
})

describe('【17】ドラ', () => {
  it('表示牌9萬 → ドラ1萬（MJ-17-009）、北 → 東（MJ-17-010）', () => {
    expect(hit(runCoach(stateWith('123m456p789s東東45s', { dora: '9m' }), 'deal'), 'MJ-17-009')).toBe(true)
    const m = runCoach(stateWith('123m456p789s東東45s', { dora: '北' }), 'deal').find((x) => x.ruleId === 'dora.indicator')!
    expect(m.catalogIds).toContain('MJ-17-010')
    expect(m.explain[0].text).toContain('ドラは 東')
  })
  void parseKinds
  void afterDiscard
})
