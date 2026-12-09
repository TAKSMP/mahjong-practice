// 対局の状態から「自分（席0）に見えている情報」だけを取り出す。
// 他家の手牌・山・裏ドラなど、見えない情報はここで落とすので、学習ルールは参照できない。

import { doraIndicators, getTurnOptions, kyokuIndex, liveRemaining, ranking, type GameState, type WinRecord } from '../engine/game'
import type { WinResult } from '../engine/yaku'
import type { Rules } from '../engine/rules'
import { doraFromIndicator, kindOf, type Kind, type Tile } from '../engine/tiles'
import type { CoachTiming } from './types'

export interface ViewDiscard {
  tile: Tile
  kind: Kind
  tsumogiri: boolean
  riichi: boolean
  /** 鳴かれた牌（河には残らない） */
  called: boolean
  /** 局内の打牌の通し番号（リーチ後に通った牌の判定用） */
  seq: number
}

export interface ViewMeld {
  type: string
  kinds: Kind[]
  /** 鳴いた相手（暗槓は undefined） */
  from?: number
}

export interface ViewPlayer {
  seat: number
  discards: ViewDiscard[]
  melds: ViewMeld[]
  riichi: boolean
  score: number
  /** 自分以外は手牌の枚数だけ */
  handCount: number
}

export interface CoachView {
  /** 自分の手牌（14枚または13枚。副露分は含まない） */
  hand: Tile[]
  handKinds: Kind[]
  /** 自分がツモった牌 */
  drawn: Tile | null
  myRiichi: boolean
  myMeldCount: number
  players: ViewPlayer[]
  doraIndicators: Kind[]
  doraKinds: Kind[]
  redTiles: Tile[]
  /** 自分の手と、場に見えている牌の枚数（種類ごと） */
  visible: number[]
  /** 自分の手以外で見えている枚数（受け入れ枚数の計算用） */
  visibleOutside: number[]
  /** 山の残り（ツモれる枚数） */
  wallLeft: number
  /** 自分の巡目（自分の捨て牌の数 + 1） */
  turn: number
  roundWind: number
  seatWind: number
  isDealer: boolean
  honba: number
  riichiSticks: number
  /** オーラスか（東風・半荘の最終局。ルールの長さから判定） */
  allLast: boolean
  /** 自分の順位（1〜4） */
  rank: number
  /** 自分が副露していないか */
  closed: boolean
  /** 採用ルール（公開情報） */
  rules: Rules
  /** 自分のフリテン状態（自分には分かる情報） */
  furitenTemp: boolean
  furitenRiichi: boolean
  /** 自分の副露（点数計算用） */
  myMelds: ViewMeld[]
  /** 自分の手にある赤牌の枚数 */
  myAka: number
  dealerSeat: number
  /** 最初の親（同点の順位決めに使う） */
  startDealer: number
  /** 局の連番（同じ局の判定をまとめるため） */
  roundNo: number
  /** 自分に鳴き・ロンの確認が出ているとき（自分の選択肢は自分に見える情報） */
  callChance: { kind: Kind; tile: Tile; from: number; ron: boolean; pon: Kind[][]; chi: Kind[][]; minkan: boolean } | null
  /** 自分の手番の選択肢 */
  turnOpts: { riichiKinds: Kind[]; ankan: Kind[]; kakan: Kind[]; tsumo: boolean } | null
  /** 局の結果（局の終わりに公開される情報：和了者の手牌・役・点数、聴牌者） */
  result: ViewResult | null
}

export interface ViewWin {
  winner: number
  from: number | null
  tileKind: Kind
  handKinds: Kind[]
  melds: ViewMeld[]
  result: WinResult
  winnerIsDealer: boolean
}
export interface ViewResult {
  type: 'win' | 'draw' | 'abort'
  title: string
  wins: ViewWin[]
  tenpai: boolean[]
  scoreDelta: number[]
  scoresBefore: number[]
  nagashi: number[]
}

export interface CoachContext {
  view: CoachView
  timing: CoachTiming
  /** 選んだ牌（select）・切った牌（discard） */
  tile?: Tile
  /** 切る前の14枚（discard のとき） */
  handBefore?: Tile[]
  /** 切る前に「自分の手以外で見えていた枚数」（切った牌はまだ手の中にあった） */
  visibleBefore?: number[]
  /** 分析結果のキャッシュ（同じ局面で何度も計算しない） */
  cache: Map<string, unknown>
}

export function buildView(s: GameState): CoachView {
  const me = s.players[0]
  const dora = doraIndicators(s).map(kindOf)
  const visible = new Array(34).fill(0)
  const outside = new Array(34).fill(0)
  for (const t of me.hand) visible[kindOf(t)]++
  for (const p of s.players) {
    for (const d of p.discards) if (d.calledBy === null) (visible[kindOf(d.tile)]++, outside[kindOf(d.tile)]++)
    for (const m of p.melds) for (const t of m.tiles) (visible[kindOf(t)]++, outside[kindOf(t)]++)
  }
  for (const k of dora) (visible[k]++, outside[k]++)
  const players: ViewPlayer[] = s.players.map((p, seat) => ({
    seat,
    discards: p.discards.map((d) => ({ tile: d.tile, kind: kindOf(d.tile), tsumogiri: d.tsumogiri, riichi: d.riichi, called: d.calledBy !== null, seq: d.seq })),
    melds: p.melds.map((m) => ({ type: m.type, kinds: m.tiles.map(kindOf), from: m.from })),
    riichi: p.riichi,
    score: p.score,
    handCount: p.hand.length,
  }))
  const order = ranking(s)
  const seatWind = (0 - s.dealer + 4) % 4
  const lastWind = s.rules.length === 'tonpuu' ? 0 : 1
  const allLast = s.roundWind >= lastWind && kyokuIndex(s) === 3
  return {
    hand: me.hand.slice(),
    handKinds: me.hand.map(kindOf),
    drawn: me.drawn,
    myRiichi: me.riichi,
    myMeldCount: me.melds.length,
    players,
    doraIndicators: dora,
    doraKinds: dora.map(doraFromIndicator),
    redTiles: s.redTiles.slice(),
    visible,
    visibleOutside: outside,
    wallLeft: liveRemaining(s),
    turn: me.discards.length + 1,
    roundWind: s.roundWind,
    seatWind,
    isDealer: s.dealer === 0,
    honba: s.honba,
    riichiSticks: s.riichiSticks,
    allLast,
    rank: order.indexOf(0) + 1,
    closed: me.melds.every((m) => m.type === 'ankan'),
    rules: s.rules,
    furitenTemp: me.furitenTemp,
    furitenRiichi: me.furitenRiichi,
    myMelds: me.melds.map((m) => ({ type: m.type, kinds: m.tiles.map(kindOf), from: m.from })),
    myAka: [...me.hand, ...me.melds.flatMap((m) => m.tiles)].filter((t) => s.redTiles.includes(t)).length,
    dealerSeat: s.dealer,
    startDealer: s.startDealer,
    roundNo: s.roundNo,
    callChance: callChanceOf(s),
    turnOpts: s.phase.type === 'action' && s.turn === 0 ? turnOptsOf(s) : null,
    result: s.roundResult
      ? {
          type: s.roundResult.type,
          title: s.roundResult.title,
          wins: s.roundResult.wins.map((w: WinRecord) => ({
            winner: w.winner,
            from: w.from,
            tileKind: kindOf(w.tile),
            handKinds: w.hand.map(kindOf),
            melds: w.melds.map((m) => ({ type: m.type, kinds: m.tiles.map(kindOf), from: m.from })),
            result: w.result,
            winnerIsDealer: w.winner === s.dealer,
          })),
          tenpai: s.roundResult.tenpai.slice(),
          scoreDelta: s.roundResult.scoreDelta.slice(),
          scoresBefore: s.roundResult.scoresBefore.slice(),
          nagashi: s.roundResult.nagashi.slice(),
        }
      : null,
  }
}

export function makeContext(view: CoachView, timing: CoachTiming, extra: Partial<CoachContext> = {}): CoachContext {
  return { view, timing, cache: new Map(), ...extra }
}

function callChanceOf(s: GameState): CoachView['callChance'] {
  const ph = s.phase
  if (ph.type !== 'response' || ph.responses[0] !== null) return null
  const o = ph.options[0]
  if (!o) return null
  return {
    kind: kindOf(ph.tile),
    tile: ph.tile,
    from: ph.from,
    ron: o.ron,
    pon: o.pon.map((v) => v.map(kindOf)),
    chi: o.chi.map((v) => v.map(kindOf)),
    minkan: !!o.minkan,
  }
}

function turnOptsOf(s: GameState): CoachView['turnOpts'] {
  try {
    const o = getTurnOptions(s, 0)
    return { riichiKinds: [...new Set(o.riichiTiles.map(kindOf))], ankan: o.ankan, kakan: o.kakan, tsumo: !!o.tsumo }
  } catch {
    return null
  }
}
