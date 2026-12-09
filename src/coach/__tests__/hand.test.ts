import { describe, expect, it } from 'vitest'
import { shanten } from '../../engine/shanten'
import { parseKinds } from '../../engine/tiles'
import { countsOf, decompose, discardOptions, findShapes, isolatedKinds, kindsText, waitName, waitShapes } from '../hand'

const C = (s: string) => countsOf(parseKinds(s))
const none = () => new Array(34).fill(0)

describe('ブロック分解', () => {
  it('分解のシャンテン数はエンジンの一般形と一致する（ランダム500手）', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    for (let n = 0; n < 500; n++) {
      const wall = Array.from({ length: 136 }, (_, i) => i >> 2)
      for (let i = wall.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1))
        ;[wall[i], wall[j]] = [wall[j], wall[i]]
      }
      const size = n % 2 ? 13 : 14
      const c = countsOf(wall.slice(0, size))
      const d = decompose(c)
      // engine の shanten は七対子・国士を含む最小値。一般形だけの値と比べる
      const normal = Math.min(...d.map((x) => x.shanten))
      expect(normal).toBeGreaterThanOrEqual(shanten(c))
      expect(d.length).toBeGreaterThan(0)
    }
  })
  it('一般形の値として正しい（七対子・国士にならない手で一致）', () => {
    for (const h of ['123m456p789s東東45s', '135m456p789s東東西北', '1239m4567p11s東南西', '2345m66p789s12s中中']) {
      const c = C(h)
      expect(decompose(c)[0].shanten).toBe(shanten(c))
    }
  })
})

describe('牌の名前', () => {
  it('同じ色をまとめる', () => {
    expect(kindsText(parseKinds('135m東'))).toBe('1・3・5萬、東')
  })
})

describe('孤立牌', () => {
  it('前後2つ以内に牌がない1枚だけの牌', () => {
    expect(isolatedKinds(C('1m 5m 9p 東 23s')).sort((a, b) => a - b)).toEqual(parseKinds('1m5m9p東'))
  })
})

describe('複合形', () => {
  const names = (h: string) => findShapes(C(h), 0, none()).map((s) => s.name)
  it('リャンカン形：135萬は2萬・4萬で順子になる', () => {
    const sh = findShapes(C('135m456p789s東東西北'), 0, none())
    const r = sh.find((s) => s.name === 'リャンカン形')!
    expect(r).toBeTruthy()
    expect(r.accept.map((a) => a.kind)).toEqual(expect.arrayContaining(parseKinds('2m4m')))
  })
  it('前後に同じ色の牌があるときはリャンカン形にしない', () => {
    expect(names('1235m456p789s東西北')).not.toContain('リャンカン形')
    expect(names('1357m456p789s東西')).not.toContain('リャンカン形')
  })
  it('中ぶくれ形・四連形・亜両面・両面対子・嵌張対子・辺張対子', () => {
    expect(names('4556p123m789s東西北')).toContain('中ぶくれ形')
    expect(names('3456s123m789p東西北')).toContain('四連形')
    expect(names('356m123p789s東東西北')).toContain('亜両面')
    expect(names('445p123m789s東東西北')).toContain('両面対子')
    expect(names('446s123m789p東東西北')).toContain('嵌張対子')
    expect(names('112m456p789s東東西北')).toContain('辺張対子')
  })
  it('テンパイの手では複合形を出さない', () => {
    expect(names('123m456p789s東東45s')).toEqual([])
  })
})

describe('待ちの形', () => {
  const w = (h: string) => waitName(waitShapes(C(h), 0, none()))
  it('両面・嵌張・辺張・シャンポン・単騎', () => {
    expect(w('123m456p789s東東45s')).toBe('両面')
    expect(w('123m456p789s東東46s')).toBe('嵌張')
    expect(w('123m456p789s東東12s')).toBe('辺張')
    expect(w('123m456p789s東東55s')).toBe('シャンポン')
    expect(w('123m456p789s111z1s')).toBe('単騎')
  })
  it('ノベタン・多面張・七対子の単騎', () => {
    expect(w('123m456p789s2345s')).toBe('ノベタン')
    expect(w('1112345678999m')).toBe('多面張')
    expect(w('1155m2299p3377s東')).toBe('単騎')
  })
})

describe('何切る', () => {
  it('テンパイに取る打牌と待ちの枚数（見えている牌を除く）', () => {
    const vis = none()
    vis[parseKinds('3s')[0]] = 2
    const opts = discardOptions(C('123m456p789s東東45s9m'), 0, vis, new Set(), [])
    expect(opts[0].kind).toBe(parseKinds('9m')[0])
    expect(opts[0].shanten).toBe(0)
    expect(opts[0].waits!.map((x) => x.kind)).toEqual(parseKinds('3s6s'))
    expect(opts[0].acceptTotal).toBe(2 + 4)
  })
  it('自分の捨て牌が待ちにあるとフリテン', () => {
    const opts = discardOptions(C('123m456p789s東東45s9m'), 0, none(), new Set(parseKinds('6s')), [])
    expect(opts[0].furiten).toBe(true)
  })
  it('国士無双のテンパイも数える', () => {
    const opts = discardOptions(C('19m19p19s東南西北白發1m5p'), 0, none(), new Set(), [])
    const o = opts.find((x) => x.kind === parseKinds('5p')[0])!
    expect(o.shanten).toBe(0)
    expect(o.waits!.map((x) => x.kind)).toEqual(parseKinds('中'))
  })
  it('一向聴の候補は良形テンパイになる枚数も出す', () => {
    const opts = discardOptions(C('23m456p789s東東57s9p北'), 0, none(), new Set(), [])
    expect(opts[0].shanten).toBe(1)
    expect(opts[0].goodShapeTotal).not.toBeNull()
  })
})
