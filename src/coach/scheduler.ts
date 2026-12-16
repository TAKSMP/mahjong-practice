// ポップアップの表示制御（仕様書 7.）
// ・同じ内容の連続表示を防ぐ　・重要度の高い解説を優先　・複数該当はまとめて1枚に
// ・習得したパターンは頻度を下げる　・苦手なパターンは優先　・重大なミス・危険は必ず警告

import { COACH_RULES } from './engine'
import { mastery, type CoachStore } from './store'
import type { CoachCategory, CoachMatch } from './types'

export type CoachMode = 'normal' | 'beginner' | 'intermediate' | 'advanced' | 'mistakes' | 'review'

export interface CoachPrefs {
  mode: CoachMode
  offCategories: CoachCategory[]
  /** 打つ前のヒント・打った後の解説 */
  when: 'before' | 'after' | 'both'
  /** 通知の頻度：少なめ＝重要な局面だけ／ふつう／多め＝学べる局面を積極的に */
  freq?: 'low' | 'normal' | 'high'
}

export interface SchedulerState {
  /** 表示した dedupeKey と、そのときの自分の打牌回数 */
  shownAt: Map<string, number>
  /** ルールごとに最後に表示した自分の打牌回数 */
  ruleAt: Map<string, number>
  /** 自分の打牌回数（局をまたいで増える） */
  clock: number
}

export const newSchedulerState = (): SchedulerState => ({ shownAt: new Map(), ruleAt: new Map(), clock: 0 })

const ruleOf = (id: string) => COACH_RULES.find((r) => r.id === id)

/** 重大：シャンテン戻し・フリテン・枯れた搭子など（重要度5） */
const critical = (m: CoachMatch) => m.importance >= 5 || m.assess === 'mistake'

/** 表示してよいか（モード・カテゴリー・難易度・非表示設定） */
export function allowed(m: CoachMatch, prefs: CoachPrefs, store: CoachStore): boolean {
  if (m.silent || m.importance <= 0) return false
  if (prefs.mode === 'normal' || prefs.mode === 'review') return false
  if (prefs.offCategories.includes(m.category)) return false
  if (store.muted.includes(m.ruleId)) return false
  const r = ruleOf(m.ruleId)
  const diff = r?.difficulty ?? 1
  if (prefs.freq === 'low' && !critical(m) && m.importance < 4) return false
  if (prefs.mode === 'mistakes') return critical(m)
  if (prefs.mode === 'beginner') return (diff <= 1 && m.importance >= 2) || critical(m)
  if (prefs.mode === 'intermediate') return diff <= 2 && (m.importance >= 2 || critical(m))
  return true
}

/** 今回のタイミングで表示するもの（重要度順、最大3件を1枚にまとめる） */
export function pick(ms: CoachMatch[], prefs: CoachPrefs, store: CoachStore, st: SchedulerState): CoachMatch[] {
  const out: CoachMatch[] = []
  const seenKeys = new Set<string>()
  const scored = ms
    .filter((m) => allowed(m, prefs, store))
    .map((m) => {
      const stat = store.stats[m.catalogIds[0] ?? m.ruleId]
      const level = mastery(stat)
      // 苦手は優先、習得済みは後回し（重大なものは常に最優先）
      const bonus = critical(m) ? 10 : level === 'weak' ? 1.5 : level === 'mastered' ? -1.5 : level === 'new' ? 0.5 : 0
      return { m, score: m.importance + bonus, level }
    })
    .sort((a, b) => b.score - a.score)
  for (const { m, level } of scored) {
    if (seenKeys.has(m.dedupeKey)) continue
    // 同じ内容は、しばらく（打牌6回）出さない。重大なものは2回
    const lastKey = st.shownAt.get(m.dedupeKey)
    const f = prefs.freq === 'low' ? 2 : prefs.freq === 'high' ? 0.5 : 1
    const gapKey = critical(m) ? 2 : Math.round(6 * f)
    if (lastKey !== undefined && st.clock - lastKey < gapKey) continue
    // ルールごとのクールダウン（習得済みは3倍に延ばす）
    const r = ruleOf(m.ruleId)
    const cd = (r?.cooldown ?? 0) * (level === 'mastered' ? 3 : 1) * f
    const lastRule = st.ruleAt.get(m.ruleId)
    if (!critical(m) && lastRule !== undefined && st.clock - lastRule < cd) continue
    seenKeys.add(m.dedupeKey)
    out.push(m)
    if (out.length >= (prefs.freq === 'low' ? 1 : 3)) break
  }
  return out
}

export function markShown(st: SchedulerState, ms: CoachMatch[]) {
  for (const m of ms) {
    st.shownAt.set(m.dedupeKey, st.clock)
    st.ruleAt.set(m.ruleId, st.clock)
  }
}
