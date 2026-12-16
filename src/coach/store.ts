// 学習記録（端末に保存）。パターンごとの遭遇・正答・誤答と、非表示にしたルール。

import type { Assessment, CoachMatch } from './types'

export interface PatternStat {
  /** 該当した回数 */
  seen: number
  /** ポップアップで表示した回数 */
  shown: number
  good: number
  mistake: number
  /** 最後に該当した日時 */
  last: number
}

export interface MistakeRecord {
  /** 再出題用：何切るの局面（自分の14枚と見えている牌） */
  id: string
  date: number
  ruleId: string
  catalogIds: string[]
  title: string
  hand: number[]
  discard: number
  best: number[]
  /** 局面の公開情報（ドラ表示牌・自分の捨て牌） */
  dora: number[]
  myDiscards: number[]
  visibleOutside: number[]
  meldCount: number
  /** 再出題の結果（正解・不正解の回数） */
  retry?: { ok: number; ng: number }
  /** 出題の種類：牌効率（既定）・押し引き */
  mode?: 'efficiency' | 'pushfold'
  /** 押し引きの局面の情報（リーチ者の河・各牌の危険度など） */
  pf?: {
    strategy: string
    text: string
    threats: { name: string; discards: number[]; riichiAt: number; dealer: boolean }[]
    rows: { kind: number; shanten: number; danger: string; reason: string }[]
  }
}

/** 対局の復習用に残す、その場面の解説（要点のみ） */
export interface ReviewEntry {
  id: string
  /** 対局ごとの識別（開始時刻） */
  game: number
  date: number
  roundLabel: string
  timing: string
  ruleId: string
  category: string
  title: string
  importance: number
  assess: Assessment
  catalogIds: string[]
  /** ポップアップに出したか */
  shown: boolean
  lines: { text: string; basis: string }[]
}

export interface CoachStore {
  version: 1
  stats: Record<string, PatternStat>
  /** 「今後この解説を表示しない」にしたルール ID */
  muted: string[]
  mistakes: MistakeRecord[]
  /** 対局の復習（新しい順、最大300件） */
  review: ReviewEntry[]
}

const KEY = 'mj-practice:coach'
const empty = (): CoachStore => ({ version: 1, stats: {}, muted: [], mistakes: [], review: [] })

export function loadCoachStore(): CoachStore {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return empty()
    const s = JSON.parse(raw) as CoachStore
    return { ...empty(), ...s }
  } catch {
    return empty()
  }
}
export function saveCoachStore(s: CoachStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* 保存できなくても対局は続ける */
  }
}

/** 一致したパターンを記録する（ポップアップに出したかどうかは shown で別に数える） */
export function recordMatches(store: CoachStore, ms: CoachMatch[], shownKeys: Set<string>): CoachStore {
  const stats = { ...store.stats }
  const now = Date.now()
  for (const m of ms) {
    for (const id of m.catalogIds.length ? m.catalogIds : [m.ruleId]) {
      const st = { ...(stats[id] ?? { seen: 0, shown: 0, good: 0, mistake: 0, last: 0 }) }
      st.seen++
      st.last = now
      if (shownKeys.has(m.dedupeKey)) st.shown++
      const a: Assessment = m.assess
      if (a === 'good') st.good++
      if (a === 'mistake') st.mistake++
      stats[id] = st
    }
  }
  return { ...store, stats }
}

/** 習得状況：遭遇5回以上・ミス率20%未満で「習得」 */
export function mastery(st: PatternStat | undefined): 'new' | 'learning' | 'mastered' | 'weak' {
  if (!st || st.seen === 0) return 'new'
  const judged = st.good + st.mistake
  if (st.mistake >= 2 && st.mistake / Math.max(1, judged) >= 0.34) return 'weak'
  if (st.seen >= 5 && (judged === 0 || st.mistake / judged < 0.2)) return 'mastered'
  return 'learning'
}
