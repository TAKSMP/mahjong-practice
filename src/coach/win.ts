// 待ちごとの和了の評価（役の有無・翻・符・点数）。対局エンジンの役判定をそのまま使い、
// 入力は自分に見える情報だけで作る（裏ドラ・一発・海底などの未確定の状況役は含めない）。

import { calcPayment, evaluateWin, type WinInput, type WinResult } from '../engine/yaku'
import type { Kind } from '../engine/tiles'
import type { CoachView } from './view'

export function winInputFor(v: CoachView, closedKinds: Kind[], winKind: Kind, tsumo: boolean, riichi = v.myRiichi): WinInput {
  return {
    closed: tsumo ? closedKinds : [...closedKinds, winKind],
    melds: v.myMelds.map((m) => ({ type: m.type as WinInput['melds'][number]['type'], kind: Math.min(...m.kinds) })),
    winKind,
    tsumo,
    seatWind: 27 + v.seatWind,
    roundWind: 27 + v.roundWind,
    riichi,
    doraKinds: v.doraKinds,
    uraKinds: [],
    akaCount: v.myAka,
    rules: v.rules,
  }
}

export interface WaitValue {
  kind: Kind
  ron: WinResult | null
  tsumo: WinResult | null
  /** リーチした場合のロン（門前でまだリーチしていないとき） */
  riichiRon: WinResult | null
  ronPoints: number
  tsumoPoints: number
}

/** 13枚の手（closedKinds）の各待ちについて、ロン・ツモ・リーチ時の評価 */
export function valueWaits(v: CoachView, closedKinds: Kind[], waits: Kind[]): WaitValue[] {
  return waits.map((w) => {
    const ron = evaluateWin(winInputFor(v, closedKinds, w, false))
    const ts = evaluateWin(winInputFor(v, [...closedKinds, w], w, true))
    const riichiRon = v.closed && !v.myRiichi ? evaluateWin(winInputFor(v, closedKinds, w, false, true)) : ron
    const dealer = v.isDealer
    return {
      kind: w,
      ron,
      tsumo: ts,
      riichiRon,
      ronPoints: ron ? calcPayment(ron.base, dealer, false, 0).ron! : 0,
      tsumoPoints: ts ? calcPayment(ts.base, dealer, true, 0).total : 0,
    }
  })
}
