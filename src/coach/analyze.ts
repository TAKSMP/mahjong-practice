// ルールが共通で使う分析（局面ごとにキャッシュする）

import { kindOf, type Kind } from '../engine/tiles'
import { countsOf, decompose, discardOptions, type Decomposition, type DiscardOption } from './hand'
import type { CoachContext } from './view'

function cached<T>(ctx: CoachContext, key: string, f: () => T): T {
  if (ctx.cache.has(key)) return ctx.cache.get(key) as T
  const v = f()
  ctx.cache.set(key, v)
  return v
}

/** 今の手牌の枚数配列 */
export const handCounts = (ctx: CoachContext) => cached(ctx, 'counts', () => countsOf(ctx.view.hand.map(kindOf)))

/** 切る前の14枚（discard のときは ctx.handBefore、それ以外は今の手が14枚ならそれ） */
export function counts14(ctx: CoachContext): number[] | null {
  return cached(ctx, 'counts14', () => {
    const v = ctx.view
    if (ctx.handBefore) return countsOf(ctx.handBefore.map(kindOf))
    if (v.hand.length + v.myMeldCount * 3 === 14) return countsOf(v.hand.map(kindOf))
    return null
  })
}

/** 13枚の手（今が13枚ならそれ） */
export function counts13(ctx: CoachContext): number[] | null {
  return cached(ctx, 'counts13', () => {
    const v = ctx.view
    if (v.hand.length + v.myMeldCount * 3 === 13) return countsOf(v.hand.map(kindOf))
    return null
  })
}

export const myDiscardKinds = (ctx: CoachContext) => cached(ctx, 'myDiscards', () => new Set<Kind>(ctx.view.players[0].discards.map((d) => d.kind)))

/** 14枚からの打牌候補（良い順） */
export function options(ctx: CoachContext): DiscardOption[] | null {
  return cached(ctx, 'options', () => {
    const c = counts14(ctx)
    if (!c) return null
    const vis = ctx.visibleBefore ?? ctx.view.visibleOutside
    // 切る前の局面では、切った牌は自分の捨て牌にまだ入っていない
    const own = new Set(myDiscardKinds(ctx))
    if (ctx.handBefore && ctx.tile !== undefined) {
      const ds = ctx.view.players[0].discards
      const last = ds[ds.length - 1]
      if (last && last.tile === ctx.tile && !ctx.view.players[0].discards.slice(0, -1).some((d) => d.kind === last.kind)) own.delete(last.kind)
    }
    return discardOptions(c.slice(), ctx.view.myMeldCount, vis, own, ctx.view.doraKinds)
  })
}

export function decomp13(ctx: CoachContext): Decomposition[] | null {
  return cached(ctx, 'decomp13', () => {
    const c = counts13(ctx)
    return c ? decompose(c, ctx.view.myMeldCount) : null
  })
}

/** 1つの打牌候補の評価が「最善と同じくらい」か。複数の合理的な打牌を誤答にしないための基準 */
export function closeToBest(o: DiscardOption, best: DiscardOption): boolean {
  if (o.shanten !== best.shanten) return false
  const diff = best.acceptTotal - o.acceptTotal
  return diff <= 2 || o.acceptTotal >= best.acceptTotal * 0.85
}

/** 明らかな受け入れロス（誤答として記録してよい差） */
export function clearLoss(o: DiscardOption, best: DiscardOption): boolean {
  if (o.shanten > best.shanten) return true
  const diff = best.acceptTotal - o.acceptTotal
  return diff >= 6 && o.acceptTotal < best.acceptTotal * 0.7
}
