// コーチの判定エンジン：登録したルールを、指定のタイミングで実行する。
// 外部 API は使わず、すべてアプリ内のルールで判定する。

import { EFFICIENCY_RULES } from './rules/efficiency'
import { ISOLATED_RULES } from './rules/isolated'
import { SHAPE_RULES } from './rules/shapes'
import { WAIT_RULES } from './rules/waits'
import { IISHANTEN_RULES } from './rules/iishanten'
import { DORA_RULES } from './rules/dora'
import { YAKU_RULES } from './rules/yaku'
import { POINT_RULES } from './rules/points'
import { FURITEN_RULES } from './rules/furiten'
import { CALL_RULES } from './rules/calls'
import { RIICHI_RULES } from './rules/riichi'
import { DEFENSE_RULES } from './rules/defense'
import { READ_RULES } from './rules/read'
import { PUSH_RULES } from './rules/push'
import { RANK_RULES } from './rules/rank'
import type { CoachMatch, CoachRule, CoachTiming } from './types'
import { buildView, makeContext, type CoachContext } from './view'
import type { GameState } from '../engine/game'
import type { Tile } from '../engine/tiles'

/** 登録されている学習ルール。追加・削除はこの配列を編集する */
export const COACH_RULES: CoachRule[] = [...EFFICIENCY_RULES, ...ISOLATED_RULES, ...SHAPE_RULES, ...WAIT_RULES, ...IISHANTEN_RULES, ...DORA_RULES, ...YAKU_RULES, ...POINT_RULES, ...FURITEN_RULES, ...CALL_RULES, ...RIICHI_RULES, ...DEFENSE_RULES, ...READ_RULES, ...PUSH_RULES, ...RANK_RULES]

export const ruleById = (id: string) => COACH_RULES.find((r) => r.id === id)

export interface RunOptions {
  /** 使うルール（省略時はすべて） */
  rules?: CoachRule[]
  /** 選んだ・切った牌 */
  tile?: Tile
  /** 切る前の14枚 */
  handBefore?: Tile[]
}

/** あるタイミングで該当するルールを判定し、重要度の高い順に返す（1つのルールの失敗で全体を止めない） */
export function runRules(ctx: CoachContext, rules: CoachRule[] = COACH_RULES): CoachMatch[] {
  const out: CoachMatch[] = []
  for (const r of rules) {
    if (!r.timings.includes(ctx.timing) && ctx.timing !== 'manual') continue
    if (ctx.timing === 'manual' && !r.timings.includes('manual')) continue
    try {
      const m = r.detect(ctx)
      if (!m) continue
      if (Array.isArray(m)) out.push(...m)
      else out.push(m)
    } catch (e) {
      if (typeof console !== 'undefined') console.warn('coach rule failed', r.id, e)
    }
  }
  return out.sort((a, b) => b.importance - a.importance)
}

/** 対局の状態から（見える情報だけを取り出して）判定する */
export function runCoach(s: GameState, timing: CoachTiming, o: RunOptions = {}): CoachMatch[] {
  const view = buildView(s)
  let visibleBefore: number[] | undefined
  if (o.handBefore && o.tile !== undefined) {
    // 切った牌は河に出ているが、切る前の局面では自分の手の中にあった
    visibleBefore = view.visibleOutside.slice()
    const k = o.tile >> 2
    if (visibleBefore[k] > 0) visibleBefore[k]--
  }
  const ctx = makeContext(view, timing, { tile: o.tile, handBefore: o.handBefore, visibleBefore })
  return runRules(ctx, o.rules)
}
