import { describe, expect, it } from 'vitest'
import { CATALOG } from '../catalog'
import { addReview, filterCatalog, gradeMistake, groupReviews, isCleared, quizOrder, recordRetry, REVIEW_MAX, summarizeStore, toReviewEntry, worthReview } from '../review'
import { mastery, type CoachStore, type MistakeRecord } from '../store'
import { runCoach } from '../engine'
import { parseKinds } from '../../engine/tiles'
import { stateWith } from './fixture'

const empty = (): CoachStore => ({ version: 1, stats: {}, muted: [], mistakes: [], review: [] })
const K = (s: string) => parseKinds(s)

describe('学習記録の集計', () => {
  it('300項目すべてが集計に入り、初期は未学習', () => {
    const sum = summarizeStore(empty())
    expect(sum.total).toBe(300)
    expect(sum.counts).toEqual({ new: 300, learning: 0, mastered: 0, weak: 0 })
    expect(sum.byCategory).toHaveLength(28)
    expect(sum.byCategory.reduce((a, c) => a + c.total, 0)).toBe(300)
  })
  it('習得・苦手・学習中の判定がカテゴリーと全体に反映される', () => {
    const st = empty()
    st.stats['MJ-01-001'] = { seen: 6, shown: 3, good: 4, mistake: 0, last: 1 }
    st.stats['MJ-01-002'] = { seen: 3, shown: 3, good: 1, mistake: 2, last: 1 }
    st.stats['MJ-01-003'] = { seen: 2, shown: 1, good: 1, mistake: 0, last: 1 }
    const sum = summarizeStore(st)
    expect(sum.counts).toMatchObject({ mastered: 1, weak: 1, learning: 1, new: 297 })
    const c = sum.byCategory.find((x) => x.category === '5ブロック理論')!
    expect(c.counts.mastered + c.counts.weak + c.counts.learning).toBeGreaterThanOrEqual(3)
  })
  it('一覧の絞り込み（カテゴリー・習得状況・語句）', () => {
    const st = empty()
    st.stats['MJ-01-001'] = { seen: 6, shown: 3, good: 4, mistake: 0, last: 1 }
    expect(filterCatalog(st, {})).toHaveLength(300)
    expect(filterCatalog(st, { mastery: 'mastered' }).map((r) => r.id)).toEqual(['MJ-01-001'])
    expect(filterCatalog(st, { category: '残りスジ' }).every((r) => r.category === '残りスジ')).toBe(true)
    expect(filterCatalog(st, { query: 'MJ-19-0' }).length).toBe(CATALOG.filter((c) => c.id.includes('MJ-19-0')).length)
  })
})

describe('対局の復習', () => {
  it('ルールの解説を要点にして残し、同じ内容は1件にまとめ、上限を超えたら古いものから消す', () => {
    const s = stateWith('123m456p789s東東45s', { riichi: [1], otherDiscards: ['9s北'] })
    const ms = runCoach(s, 'otherRiichi')
    expect(ms.length).toBeGreaterThan(0)
    const e = toReviewEntry(ms[0], { game: 1, roundLabel: '東1局', timing: 'otherRiichi', shown: true })
    expect(e.lines.length).toBeGreaterThan(0)
    expect(e.lines.length).toBeLessThanOrEqual(8)
    const st1 = addReview(empty(), [e])
    const st2 = addReview(st1, [{ ...e, title: '更新' }])
    expect(st2.review).toHaveLength(1)
    expect(st2.review[0].title).toBe('更新')
    const many = Array.from({ length: REVIEW_MAX + 20 }, (_, i) => ({ ...e, id: `x${i}` }))
    expect(addReview(empty(), many).review).toHaveLength(REVIEW_MAX)
  })
  it('残す条件：表示したもの・ミス・復習モードの重要度2以上', () => {
    const s = stateWith('123m456p789s東東45s', { riichi: [1], otherDiscards: ['9s北'] })
    const m = runCoach(s, 'otherRiichi')[0]
    expect(worthReview({ ...m, importance: 1, assess: 'info' }, false, false)).toBe(false)
    expect(worthReview({ ...m, importance: 1, assess: 'info' }, true, false)).toBe(true)
    expect(worthReview({ ...m, importance: 1, assess: 'mistake' }, false, false)).toBe(true)
    expect(worthReview({ ...m, importance: 3, assess: 'info' }, false, true)).toBe(true)
    expect(worthReview({ ...m, importance: 3, assess: 'info' }, false, false)).toBe(false)
    expect(worthReview({ ...m, importance: 3, assess: 'info', silent: true }, true, true)).toBe(false)
  })
  it('対局ごと・局ごとにまとめる（新しい対局が先）', () => {
    const s = stateWith('123m456p789s東東45s', { riichi: [1], otherDiscards: ['9s北'] })
    const m = runCoach(s, 'otherRiichi')[0]
    const mk = (game: number, label: string, id: string, assess: 'info' | 'mistake') => ({ ...toReviewEntry(m, { game, roundLabel: label, timing: 't', shown: true }), id, assess })
    const g = groupReviews([mk(1, '東1局', 'a', 'info'), mk(2, '東1局', 'b', 'mistake'), mk(2, '東2局', 'c', 'info')])
    expect(g.map((x) => x.game)).toEqual([2, 1])
    expect(g[0].rounds.map((r) => r.label)).toEqual(['東1局', '東2局'])
    expect(g[0].mistakes).toBe(1)
  })
})

describe('間違えた場面の再出題', () => {
  // 234m 456p 678s 56m 3p 3p + 北 + 白：テンパイを崩す 5m 切りは誤り。北/白切りが最善
  const rec = (): MistakeRecord => ({
    id: 'm1',
    date: 1,
    ruleId: 'eff.shanten',
    catalogIds: ['MJ-01-004'],
    title: 'シャンテンを戻す打牌',
    hand: K('234m456p678s56m33p北白'),
    discard: K('5m')[0],
    best: [K('北')[0], K('白')[0]],
    dora: K('2p'),
    myDiscards: [],
    visibleOutside: new Array(34).fill(0),
    meldCount: 0,
  })
  it('最善と同じ評価の打牌は正解、受け入れが減る打牌は不正解', () => {
    expect(gradeMistake(rec(), K('北')[0]).ok).toBe(true)
    expect(gradeMistake(rec(), K('白')[0]).ok).toBe(true)
    const bad = gradeMistake(rec(), K('5m')[0])
    expect(bad.ok).toBe(false)
    expect(bad.chosen?.shanten).toBeGreaterThan(bad.best[0].shanten)
  })
  it('結果が学習記録に入り、克服の判定ができる', () => {
    let st: CoachStore = { ...empty(), mistakes: [rec()] }
    st = recordRetry(st, 'm1', false)
    expect(st.mistakes[0].retry).toEqual({ ok: 0, ng: 1 })
    expect(st.stats['MJ-01-004']).toMatchObject({ seen: 1, mistake: 1 })
    st = recordRetry(recordRetry(st, 'm1', true), 'm1', true)
    expect(st.mistakes[0].retry).toEqual({ ok: 2, ng: 1 })
    expect(isCleared(st.mistakes[0])).toBe(true)
    expect(st.stats['MJ-01-004']).toMatchObject({ seen: 3, good: 2, mistake: 1 })
    // 苦手の判定にも反映される（ミスが続くと weak）
    let w: CoachStore = { ...empty(), mistakes: [rec()] }
    w = recordRetry(recordRetry(w, 'm1', false), 'm1', false)
    expect(mastery(w.stats['MJ-01-004'])).toBe('weak')
  })
  it('出題順：未克服で間違えが多いものを先に', () => {
    const a = { ...rec(), id: 'a', retry: { ok: 3, ng: 0 }, date: 5 }
    const b = { ...rec(), id: 'b', retry: { ok: 0, ng: 2 }, date: 4 }
    const c = { ...rec(), id: 'c', date: 3 }
    expect(quizOrder([a, b, c]).map((x) => x.id)).toEqual(['b', 'c', 'a'])
  })
})
