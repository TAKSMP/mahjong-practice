// ルール共通の小さな部品
import type { CoachLine, CoachMatch, CoachRule } from '../types'
import { kindText } from '../hand'
import type { Accept, DiscardOption } from '../hand'

export const calc = (text: string): CoachLine => ({ text, basis: 'calc' })
export const rule = (text: string): CoachLine => ({ text, basis: 'rule' })
export const heur = (text: string): CoachLine => ({ text, basis: 'heuristic' })

export const shText = (n: number) => (n <= -1 ? '和了' : n === 0 ? 'テンパイ' : `${n}シャンテン`)
export const acceptText = (a: Accept[]) => a.map((x) => `${kindText(x.kind)}${x.left}枚`).join('・')
export const optLine = (o: DiscardOption) =>
  `${kindText(o.kind)}切り：${shText(o.shanten)}、受け入れ${o.accept.length}種${o.acceptTotal}枚${o.goodShapeTotal !== null ? `（良形テンパイになる牌${o.goodShapeTotal}枚）` : ''}${o.waits ? `、待ち ${acceptText(o.waits)}${o.furiten ? '（フリテン）' : ''}` : ''}`

/** 最善と同じ評価の打牌（複数ある） */
export function bestGroup(opts: DiscardOption[]): DiscardOption[] {
  const best = opts[0]
  return opts.filter((o) => o.shanten === best.shanten && o.acceptTotal === best.acceptTotal)
}

/** ルールの値から CoachMatch を作る（省略した項目は既定値） */
export function mk(r: CoachRule, m: Partial<CoachMatch> & Pick<CoachMatch, 'title' | 'reason' | 'explain' | 'dedupeKey' | 'catalogIds'>): CoachMatch {
  return {
    ruleId: r.id,
    category: r.category,
    importance: r.importance,
    highlights: [],
    assess: 'info',
    ...m,
  }
}
