// 判断の時点の場の状況（レポートで「そのときの場」を振り返るための記録）
// 容量を抑えるため、牌は「種類×2＋赤」の整数、河は「牌×8＋フラグ」の整数で持つ。

import { doraIndicators, liveRemaining, seatWindIndex, type GameState } from '../engine/game'
import { kindOf, sortTiles, type Tile } from '../engine/tiles'

export interface SnapSeat {
  /** 点数 */
  s: number
  /** リーチ宣言牌が河の何枚目か（リーチなしは -1） */
  r: number
  /** 副露：[種類, 牌[], 鳴いた相手の席 or -1] */
  m: [string, number[], number][]
  /** 河：牌×8 + (1=ツモ切り, 2=リーチ宣言牌, 4=鳴かれた) */
  c: number[]
}

export interface Snap {
  /** 場風(0=東)・親の席・本場・供託 */
  w: number
  d: number
  h: number
  k: number
  /** ドラ表示牌 */
  di: number[]
  /** 山の残り枚数 */
  left: number
  /** 席ごと（0=あなた） */
  p: SnapSeat[]
  /** あなたの手牌（ツモ牌を除く）・ツモ牌（なければ null） */
  hand: number[]
  dr: number | null
}

const enc = (s: GameState, t: Tile): number => kindOf(t) * 2 + (s.redTiles.includes(t) ? 1 : 0)

/** いまの状態から記録を作る（自分の手番の前・鳴きを決める前に呼ぶ） */
export function takeSnap(s: GameState): Snap {
  const me = s.players[0]
  return {
    w: s.roundWind,
    d: s.dealer,
    h: s.honba,
    k: s.riichiSticks,
    di: doraIndicators(s).map((t) => enc(s, t)),
    left: liveRemaining(s),
    p: s.players.map((p) => ({
      s: p.score,
      r: p.riichi || p.riichiPending ? p.riichiIndex : -1,
      m: p.melds.map((m) => [m.type, m.tiles.map((t) => enc(s, t)), m.from ?? -1] as [string, number[], number]),
      c: p.discards.map((d, i) => enc(s, d.tile) * 8 + (d.tsumogiri ? 1 : 0) + ((p.riichi || p.riichiPending) && i === p.riichiIndex ? 2 : 0) + (d.calledBy !== null ? 4 : 0)),
    })),
    // ツモ牌は手牌の配列にも入っている。並べて見せるために手牌からは除く
    hand: sortTiles(me.hand.filter((t) => t !== me.drawn)).map((t) => enc(s, t)),
    dr: me.drawn !== null && me.hand.includes(me.drawn) ? enc(s, me.drawn) : null,
  }
}

export const snapSeatWind = (sn: Snap, seat: number) => (seat - sn.d + 4) % 4
export { seatWindIndex }
