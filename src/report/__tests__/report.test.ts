import { describe, expect, it } from 'vitest'
import type { Feedback, Verdict } from '../../engine/advisor'
import { addReport, gradeOf, summarize, toDecisions, type GameReport, type ReportDecision, type ReportRound } from '../report'

const d = (verdict: Verdict, chosen = 1, best = 2): ReportDecision => ({ chosen, best, verdict, title: 't', line: `理由-${verdict}` })
const round = (label: string, vs: Verdict[], delta = 0): ReportRound => ({ label, decisions: vs.map((v) => d(v)), delta })
const report = (rounds: ReportRound[]): GameReport => ({ id: 'x', date: 0, rounds, rank: 2, points: 5 })
const rep = (v: Verdict, n: number): Verdict[] => Array.from({ length: n }, () => v)

describe('AI分析レポート', () => {
  it('全部最善なら一致率100%・スコア100・S', () => {
    const s = summarize(report([round('東1局', rep('best', 10))]))
    expect(s.total).toBe(10)
    expect(s.matchRate).toBe(100)
    expect(s.score).toBe(100)
    expect(s.grade).toBe('S')
    expect(s.mistakes).toHaveLength(0)
    expect(s.advice.join('')).toContain('大きなミスはありません')
  })

  it('スコアは 最善1・良い0.85・もう一歩0.5・要注意0 の加重平均', () => {
    // 4つ: 1 + 0.85 + 0.5 + 0 = 2.35 / 4 = 58.75 → 59
    const s = summarize(report([round('東1局', ['best', 'good', 'soso', 'bad'])]))
    expect(s.score).toBe(59)
    expect(s.matchRate).toBe(25)
    expect(s.grade).toBe('D')
  })

  it('評価の境目', () => {
    expect(gradeOf(92)).toBe('S')
    expect(gradeOf(91)).toBe('A')
    expect(gradeOf(85)).toBe('A')
    expect(gradeOf(84)).toBe('B')
    expect(gradeOf(75)).toBe('B')
    expect(gradeOf(65)).toBe('C')
    expect(gradeOf(64)).toBe('D')
  })

  it('見直したい打牌は 要注意 → もう一歩 の順に、最大6件', () => {
    const s = summarize(report([round('東1局', ['soso', 'bad', 'soso', 'best', 'soso', 'bad', 'soso', 'soso', 'soso', 'soso'])]))
    expect(s.mistakes).toHaveLength(6)
    expect(s.mistakes.slice(0, 2).map((m) => m.decision.verdict)).toEqual(['bad', 'bad'])
    expect(s.mistakes.slice(2).every((m) => m.decision.verdict === 'soso')).toBe(true)
    // 要注意は対局の順（2打目 → 6打目）
    expect(s.mistakes.slice(0, 2).map((m) => m.turn)).toEqual([2, 6])
  })

  it('局ごとの一致率と収支を出す。打牌がない局は含めない', () => {
    const s = summarize(report([round('東1局', ['best', 'bad'], -1000), round('東2局', [], 3000), round('東3局', rep('best', 4), 8000)]))
    expect(s.rounds.map((r) => r.label)).toEqual(['東1局', '東3局'])
    expect(s.rounds[0]).toMatchObject({ total: 2, matchRate: 50, bad: 1, delta: -1000 })
    expect(s.rounds[1]).toMatchObject({ matchRate: 100, delta: 8000 })
  })

  it('打牌が少ないときは参考程度とだけ伝える', () => {
    const s = summarize(report([round('東1局', ['best', 'bad'])]))
    expect(s.advice).toHaveLength(1)
    expect(s.advice[0]).toContain('参考程度')
  })

  it('ミスが終盤に集まっていれば終盤の助言を出す', () => {
    const vs: Verdict[] = [...rep('best', 9), 'bad', 'bad', 'soso', 'best']
    const s = summarize(report([round('東1局', vs)]))
    expect(s.advice.join('')).toContain('終盤')
  })

  it('ミスが序盤に集まっていれば序盤の助言を出す', () => {
    const vs: Verdict[] = ['bad', 'soso', 'bad', ...rep('best', 9)]
    const s = summarize(report([round('東1局', vs)]))
    expect(s.advice.join('')).toContain('序盤')
  })

  it('一致率の低い局を名指しする（2局以上のとき）', () => {
    const s = summarize(report([round('東1局', rep('best', 6)), round('東2局', ['bad', 'bad', 'soso', 'best', 'bad'])]))
    expect(s.advice.join('')).toContain('東2局')
  })

  it('リーチ後の自動ツモ切りは記録に入れない', () => {
    const fb = (title: string): Feedback => ({ verdict: 'best', title, lines: ['x'], chosenKind: 3, bestKind: 3 })
    const ds = toDecisions([fb('リーチ中'), fb('ナイス')])
    expect(ds).toHaveLength(1)
    expect(ds[0]).toMatchObject({ chosen: 3, best: 3, line: 'x' })
  })

  it('一覧は新しい順で、同じidは置き換える', () => {
    const a = { ...report([]), id: 'a' }
    const b = { ...report([]), id: 'b' }
    const list = addReport(addReport([], a), b)
    expect(list.map((x) => x.id)).toEqual(['b', 'a'])
    expect(addReport(list, { ...a, rank: 1 }).map((x) => x.id)).toEqual(['a', 'b'])
  })
})
