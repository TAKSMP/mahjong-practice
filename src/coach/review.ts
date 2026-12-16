// 学習記録の集計・復習・再出題（画面から独立した純粋な処理）
import { CATALOG, type CatalogItem } from './catalog'
import { COACH_CATEGORIES } from './categories'
import { discardOptions, type DiscardOption } from './hand'
import { mastery, type CoachStore, type MistakeRecord, type PatternStat, type ReviewEntry } from './store'
import type { CoachCategory, CoachMatch } from './types'
import { doraFromIndicator, type Kind } from '../engine/tiles'

export type Mastery = ReturnType<typeof mastery>

export interface Summary {
  total: number
  counts: Record<Mastery, number>
  byCategory: { category: CoachCategory; total: number; counts: Record<Mastery, number> }[]
}

const zero = (): Record<Mastery, number> => ({ new: 0, learning: 0, mastered: 0, weak: 0 })

/** 300項目の習得状況（カテゴリー別・全体） */
export function summarizeStore(store: CoachStore): Summary {
  const counts = zero()
  const cat = new Map<string, Record<Mastery, number>>()
  for (const c of COACH_CATEGORIES) cat.set(c, zero())
  for (const item of CATALOG) {
    const m = mastery(store.stats[item.id])
    counts[m]++
    const row = cat.get(item.category) ?? zero()
    row[m]++
    cat.set(item.category, row)
  }
  return {
    total: CATALOG.length,
    counts,
    byCategory: COACH_CATEGORIES.map((category) => {
      const c = cat.get(category) ?? zero()
      return { category, total: c.new + c.learning + c.mastered + c.weak, counts: c }
    }),
  }
}

export const MASTERY_JP: Record<Mastery, string> = { new: '未学習', learning: '学習中', mastered: '習得', weak: '苦手' }

/** パターン一覧の絞り込み */
export function filterCatalog(store: CoachStore, o: { category?: CoachCategory | ''; mastery?: Mastery | ''; query?: string }): (CatalogItem & { stat: PatternStat | undefined; level: Mastery })[] {
  const q = (o.query ?? '').trim()
  return CATALOG.filter((c) => (!o.category || c.category === o.category) && (!q || c.text.includes(q) || c.id.includes(q)))
    .map((c) => ({ ...c, stat: store.stats[c.id], level: mastery(store.stats[c.id]) }))
    .filter((c) => !o.mastery || c.level === o.mastery)
}

// ---- 対局の復習 ----
const trim = (t: string) => (t.length > 220 ? t.slice(0, 220) + '…' : t)

/** 復習に残す要点（理由・解説・推奨・注意） */
export function toReviewEntry(m: CoachMatch, o: { game: number; roundLabel: string; timing: string; shown: boolean }): ReviewEntry {
  const lines = [m.reason, ...m.explain, ...(m.recommend ? [m.recommend] : []), ...(m.why ?? []), ...(m.caution ?? [])].slice(0, 8)
  return {
    id: `${o.game}:${m.dedupeKey}`,
    game: o.game,
    date: Date.now(),
    roundLabel: o.roundLabel,
    timing: o.timing,
    ruleId: m.ruleId,
    category: m.category,
    title: m.title,
    importance: m.importance,
    assess: m.assess,
    catalogIds: m.catalogIds,
    shown: o.shown,
    lines: lines.map((l) => ({ text: trim(l.text), basis: l.basis })),
  }
}

export const REVIEW_MAX = 300

/** 復習の記録を足す（同じ対局の同じ内容は1つにまとめ、古いものから消す） */
export function addReview(store: CoachStore, entries: ReviewEntry[]): CoachStore {
  if (!entries.length) return store
  const ids = new Set(entries.map((e) => e.id))
  const keep = store.review.filter((e) => !ids.has(e.id))
  return { ...store, review: [...entries, ...keep].slice(0, REVIEW_MAX) }
}

/** 復習に残すか：表示したもの・ミス・復習モードでは重要度2以上 */
export function worthReview(m: CoachMatch, shown: boolean, reviewMode: boolean): boolean {
  if (m.silent || m.importance <= 0) return false
  return shown || m.assess === 'mistake' || (reviewMode && m.importance >= 2)
}

export interface GameReview {
  game: number
  date: number
  rounds: { label: string; entries: ReviewEntry[] }[]
  mistakes: number
  total: number
}

/** 対局ごとにまとめる（新しい対局が先） */
export function groupReviews(entries: ReviewEntry[]): GameReview[] {
  const games = new Map<number, ReviewEntry[]>()
  for (const e of entries) games.set(e.game, [...(games.get(e.game) ?? []), e])
  return [...games.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([game, list]) => {
      const rounds: GameReview['rounds'] = []
      for (const e of [...list].sort((a, b) => a.date - b.date)) {
        let r = rounds.find((x) => x.label === e.roundLabel)
        if (!r) rounds.push((r = { label: e.roundLabel, entries: [] }))
        r.entries.push(e)
      }
      return { game, date: Math.max(...list.map((e) => e.date)), rounds, mistakes: list.filter((e) => e.assess === 'mistake').length, total: list.length }
    })
}

// ---- 間違えた場面の再出題 ----
export interface Retry {
  ok: boolean
  chosen: DiscardOption | null
  best: DiscardOption[]
  all: DiscardOption[]
}

/** 保存した局面で、選んだ牌が最善と同じ評価か判定する */
export function gradeMistake(rec: MistakeRecord, chosen: Kind): Retry {
  const counts = new Array(34).fill(0)
  for (const k of rec.hand) counts[k]++
  const all = discardOptions(counts, rec.meldCount, rec.visibleOutside, new Set(rec.myDiscards), rec.dora.map(doraFromIndicator))
  const top = all[0]
  const best = all.filter((o) => o.shanten === top.shanten && o.acceptTotal === top.acceptTotal)
  const c = all.find((o) => o.kind === chosen) ?? null
  // 押し引きの局面は、保存した正解（安全度・押す価値で決めた牌）だけで採点する
  if (rec.mode === 'pushfold') return { ok: rec.best.includes(chosen), chosen: c, best: all.filter((o) => rec.best.includes(o.kind)), all }
  const ok = rec.best.includes(chosen) || best.some((o) => o.kind === chosen)
  return { ok, chosen: c, best, all }
}

/** 再出題の結果を学習記録に反映する（正解は good、不正解は mistake） */
export function recordRetry(store: CoachStore, id: string, ok: boolean): CoachStore {
  const rec = store.mistakes.find((m) => m.id === id)
  if (!rec) return store
  const stats = { ...store.stats }
  for (const cid of rec.catalogIds.length ? rec.catalogIds : [rec.ruleId]) {
    const st = { ...(stats[cid] ?? { seen: 0, shown: 0, good: 0, mistake: 0, last: 0 }) }
    st.seen++
    st.last = Date.now()
    if (ok) st.good++
    else st.mistake++
    stats[cid] = st
  }
  const mistakes = store.mistakes.map((m) => (m.id === id ? { ...m, retry: { ok: (m.retry?.ok ?? 0) + (ok ? 1 : 0), ng: (m.retry?.ng ?? 0) + (ok ? 0 : 1) } } : m))
  return { ...store, stats, mistakes }
}

/** 出題の順番：まだ解けていないものを先に、間違えが多いものを優先 */
export function quizOrder(mistakes: MistakeRecord[]): MistakeRecord[] {
  const score = (m: MistakeRecord) => (m.retry?.ok ?? 0) * 2 - (m.retry?.ng ?? 0) * 2 - m.date / 1e13
  return [...mistakes].sort((a, b) => score(a) - score(b))
}

/** 2回連続ではなく、通算で2回以上正解した場面は「克服」とみなす */
export const isCleared = (m: MistakeRecord) => (m.retry?.ok ?? 0) >= 2 && (m.retry?.ok ?? 0) > (m.retry?.ng ?? 0)
