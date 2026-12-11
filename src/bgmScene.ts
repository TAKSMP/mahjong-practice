import { kyokuIndex, liveRemaining, type GameState } from './engine/game'
import type { BgmKey } from './bgm'

/** ハイテイ間近とみなす、山の残り枚数（2巡ぶん） */
export const HAITEI_NEAR = 8

/** 対局中の場面からBGMを決める（上ほど優先） */
export function gameBgm(s: GameState): BgmKey {
  const ph = s.phase.type
  if (ph === 'roundEnd' || ph === 'gameEnd') return 'score'
  const me = s.players[0].riichi
  const other = s.players.slice(1).some((p) => p.riichi)
  if (me && other) return 'riichi-both'
  if (me) return 'riichi-self'
  if (other) return 'riichi-other'
  if (liveRemaining(s) <= HAITEI_NEAR) return 'haitei'
  const lastWind = s.rules.length === 'tonpuu' ? 0 : 1
  if (s.roundWind >= lastWind && kyokuIndex(s) === 3) return 'all-last'
  return s.dealer === 0 ? 'normal-dealer' : 'normal-child'
}
