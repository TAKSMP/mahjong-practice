// AI分析レポート（対局後に、自分の打牌をAI推奨と比べて評価する）
// 「AI」はこのアプリの打ち筋サポート（牌効率と安全度の評価）のこと。

import type { Feedback, Verdict } from '../engine/advisor'
import type { DecisionMeta, RoundEvent } from '../learn/replayAnalyzer'

export interface ReportDecision {
  /** 実際に切った牌の種類 */
  chosen: number
  /** AI推奨の牌の種類 */
  best: number
  verdict: Verdict
  title: string
  /** 理由の1行目 */
  line: string
  /** 牌譜検討の判断材料（古い記録にはない） */
  m?: DecisionMeta
}

export interface ReportRound {
  /** 「東1局」など */
  label: string
  decisions: ReportDecision[]
  /** その局での自分の点数の増減 */
  delta: number
  /** 鳴きの判断・オーラスの条件 */
  events?: RoundEvent[]
  /** 自分が和了した点数・放銃した点数 */
  win?: number
  dealIn?: number
  /** 局の終了時の順位 */
  rankAfter?: number
  /** 通算の局数（牌譜の局と対応させる） */
  rn?: number
}

export interface GameReport {
  id: string
  date: number
  rounds: ReportRound[]
  /** 最終順位（1〜4）。途中で終わった場合は null */
  rank: number | null
  /** 最終ポイント（ウマ・オカ込み） */
  points: number | null
}

export const VERDICT_JP: Record<Verdict, string> = { best: '最善', good: '良い', soso: 'もう一歩', bad: '要注意' }

/** スコアへの重み（最善=満点、要注意=0点） */
const WEIGHT: Record<Verdict, number> = { best: 1, good: 0.85, soso: 0.5, bad: 0 }

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'

export function gradeOf(score: number): Grade {
  if (score >= 92) return 'S'
  if (score >= 85) return 'A'
  if (score >= 75) return 'B'
  if (score >= 65) return 'C'
  return 'D'
}

/** 打牌ごとの評価を記録用に変換する。リーチ後の自動ツモ切りは判断ではないので除く */
export function toDecisions(fb: Feedback[]): ReportDecision[] {
  return fb
    .filter((f) => f.title !== 'リーチ中')
    .map((f) => ({ chosen: f.chosenKind, best: f.bestKind, verdict: f.verdict, title: f.title, line: f.lines[0] ?? '', ...(f.meta ? { m: f.meta } : {}) }))
}

export type Counts = Record<Verdict, number>

const emptyCounts = (): Counts => ({ best: 0, good: 0, soso: 0, bad: 0 })

function countOf(ds: ReportDecision[]): Counts {
  const c = emptyCounts()
  for (const d of ds) c[d.verdict]++
  return c
}

const scoreOf = (c: Counts): number => {
  const n = c.best + c.good + c.soso + c.bad
  if (n === 0) return 0
  return Math.round(((c.best * WEIGHT.best + c.good * WEIGHT.good + c.soso * WEIGHT.soso + c.bad * WEIGHT.bad) / n) * 100)
}

const rateOf = (c: Counts): number => {
  const n = c.best + c.good + c.soso + c.bad
  return n === 0 ? 0 : Math.round((c.best / n) * 100)
}

export interface RoundSummary {
  label: string
  total: number
  matchRate: number
  bad: number
  delta: number
}

export interface Mistake {
  roundLabel: string
  /** 局の中で何打目か（1始まり） */
  turn: number
  decision: ReportDecision
  rn?: number
}

export interface ReportSummary {
  total: number
  counts: Counts
  /** 最善と一致した割合（%） */
  matchRate: number
  /** AIスコア（0〜100） */
  score: number
  grade: Grade
  rounds: RoundSummary[]
  mistakes: Mistake[]
  advice: string[]
}

const MISTAKE_LIMIT = 6

export function summarize(r: GameReport): ReportSummary {
  const all = r.rounds.flatMap((x) => x.decisions)
  const counts = countOf(all)
  const total = all.length
  const score = scoreOf(counts)
  const rounds: RoundSummary[] = r.rounds
    .filter((x) => x.decisions.length > 0)
    .map((x) => {
      const c = countOf(x.decisions)
      return { label: x.label, total: x.decisions.length, matchRate: rateOf(c), bad: c.bad, delta: x.delta }
    })

  const flagged: Mistake[] = []
  for (const rd of r.rounds) {
    rd.decisions.forEach((d, i) => {
      if (d.verdict === 'bad' || d.verdict === 'soso') flagged.push({ roundLabel: rd.label, turn: i + 1, decision: d, rn: rd.rn })
    })
  }
  // 要注意 → もう一歩 の順。同じ評価なら対局の順
  const mistakes = flagged
    .map((m, order) => ({ m, order }))
    .sort((a, b) => (a.m.decision.verdict === b.m.decision.verdict ? a.order - b.order : a.m.decision.verdict === 'bad' ? -1 : 1))
    .slice(0, MISTAKE_LIMIT)
    .map((x) => x.m)

  return { total, counts, matchRate: rateOf(counts), score, grade: gradeOf(score), rounds, mistakes, advice: adviceOf(total, counts, flagged, rounds) }
}

function adviceOf(total: number, counts: Counts, flagged: Mistake[], rounds: RoundSummary[]): string[] {
  const out: string[] = []
  if (total < 8) {
    out.push('打牌の数がまだ少ないので、参考程度に見てください。')
    return out
  }
  const score = scoreOf(counts)
  if (score >= 92) out.push('AIの推奨とほぼ一致していて、とても安定した打牌です。')
  else if (score >= 85) out.push('全体的にAIの推奨に近い、良い打牌です。')
  else if (score >= 75) out.push('大きく崩れていない打牌です。「要注意」と「もう一歩」を見直すと、さらに伸びます。')
  else if (score >= 65) out.push('迷う場面でAIの推奨と離れることが多めです。下の「見直したい打牌」から確認しましょう。')
  else out.push('AIの推奨と離れた打牌が目立ちます。まずは「要注意」の理由を1つずつ読んでみましょう。')

  if (counts.bad / total >= 0.1) out.push(`「要注意」の打牌が ${counts.bad} 回ありました。同じ形がまた出たら思い出せるよう、理由を読んでおきましょう。`)

  // ミスがどのあたりに集まっているか
  if (flagged.length >= 3) {
    const late = flagged.filter((m) => m.turn >= 10).length
    const early = flagged.filter((m) => m.turn <= 6).length
    if (late / flagged.length >= 0.6) out.push('ミスは10打目以降（終盤）に集まっています。押すか引くかの判断と、安全な牌を残しておくことを意識してみましょう。')
    else if (early / flagged.length >= 0.6) out.push('ミスは序盤（6打目まで）に集まっています。受け入れの広い切り方など、手づくりの基本を意識してみましょう。')
  }

  const weak = rounds.filter((r) => r.total >= 4).sort((a, b) => a.matchRate - b.matchRate)[0]
  if (weak && weak.matchRate <= 40 && rounds.length >= 2) out.push(`${weak.label}は一致率が ${weak.matchRate}% と低めでした。この局を振り返ってみましょう。`)

  if (counts.bad === 0 && counts.soso <= Math.round(total * 0.1)) out.push('大きなミスはありませんでした。')
  return out
}

// ---- 保存（直近の対局だけ端末に残す） ----

const KEY = 'mj-practice:reports'
const MAX_REPORTS = 30

export function loadReports(): GameReport[] {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(v) ? (v as GameReport[]).filter((x) => x && typeof x.id === 'string' && Array.isArray(x.rounds)) : []
  } catch {
    return []
  }
}

export function saveReports(list: GameReport[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_REPORTS)))
  } catch {
    // 保存できない環境でも遊べるようにする
  }
}

/** 新しい対局のレポートを先頭に追加した一覧を返す */
export function addReport(list: GameReport[], r: GameReport): GameReport[] {
  return [r, ...list.filter((x) => x.id !== r.id)].slice(0, MAX_REPORTS)
}
