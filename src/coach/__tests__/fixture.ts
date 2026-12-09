import { createGame, type GameState } from '../../engine/game'
import { DEFAULT_RULES } from '../../engine/rules'
import { parseKinds, type Tile } from '../../engine/tiles'

/** 自分の手牌と捨て牌を指定した局面を作る（他家の手牌は使わない） */
export function stateWith(hand: string, o: { myDiscards?: string; otherDiscards?: string[]; riichi?: number[]; dora?: string; myMelds?: { type: 'chi' | 'pon' | 'ankan'; tiles: string; from?: number }[] } = {}): GameState {
  const s = createGame({ ...DEFAULT_RULES, aka: 0 } as typeof DEFAULT_RULES, 1)
  const used = new Set<number>()
  const take = (k: number): Tile => {
    for (let i = 0; i < 4; i++) {
      const t = k * 4 + i
      if (!used.has(t)) {
        used.add(t)
        return t
      }
    }
    throw new Error('5枚目: ' + k)
  }
  s.redTiles = []
  s.players[0].hand = parseKinds(hand).map(take)
  s.players[0].melds = (o.myMelds ?? []).map((m) => ({ type: m.type, tiles: parseKinds(m.tiles).map(take), from: m.from }))
  s.players[0].riichi = false
  s.players[0].drawn = s.players[0].hand.length === 14 ? s.players[0].hand[13] : null
  let seq = 0
  s.players.forEach((p, i) => {
    const str = i === 0 ? o.myDiscards : o.otherDiscards?.[i - 1]
    p.discards = str ? parseKinds(str).map((k) => ({ tile: take(k), tsumogiri: false, riichi: false, calledBy: null, seq: seq++ })) : []
    if (i > 0) {
      p.melds = []
      p.riichi = !!o.riichi?.includes(i)
      // リーチ者は最後の捨て牌を宣言牌にする
      if (p.riichi && p.discards.length) p.discards[p.discards.length - 1].riichi = true
    }
  })
  // ドラ表示牌（他の牌と重複しないように取り直す）
  s.doraRevealed = 1
  s.wall[126] = take(parseKinds(o.dora ?? '發')[0])
  s.turn = 0
  s.phase = { type: 'action', afterCall: false }
  return s
}

export const T = (s: GameState, kind: string): Tile => {
  const k = parseKinds(kind)[0]
  const t = s.players[0].hand.find((x) => x >> 2 === k)
  if (t === undefined) throw new Error('not in hand ' + kind)
  return t
}

/** 自分が牌を切った後の局面と、切る前の14枚 */
export function afterDiscard(s: GameState, kind: string): { before: Tile[]; tile: Tile } {
  const tile = T(s, kind)
  const before = s.players[0].hand.slice()
  s.players[0].hand = before.filter((x) => x !== tile)
  s.players[0].discards.push({ tile, tsumogiri: false, riichi: false, calledBy: null, seq: 99 })
  s.players[0].drawn = null
  s.turn = 1
  s.phase = { type: 'draw' }
  return { before, tile }
}
