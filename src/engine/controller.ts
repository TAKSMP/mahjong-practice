// 進行の自動処理（CPUの手番・応答をまとめて進める）

import type { CpuLevel } from './ai'
import { decideCall, decideTurn } from './aiProvider'
import { applyTurnAction, drawTile, respond, type GameState } from './game'

export type StepResult = 'progress' | 'waitHuman' | 'roundEnd' | 'gameEnd'

/**
 * 1ステップだけ進める。人間（humanSeats）の入力が必要なら 'waitHuman'。
 */
export function autoStep(s: GameState, level: CpuLevel, humanSeats: number[] = [0]): StepResult {
  const ph = s.phase
  switch (ph.type) {
    case 'draw':
      drawTile(s)
      return 'progress'
    case 'action':
      if (humanSeats.includes(s.turn)) return 'waitHuman'
      applyTurnAction(s, decideTurn(s, s.turn, s.players[s.turn].cpu?.level ?? level).action)
      return 'progress'
    case 'response': {
      for (let seat = 0; seat < 4; seat++) {
        if (ph.responses[seat] !== null) continue
        if (humanSeats.includes(seat)) continue
        respond(s, seat, decideCall(s, seat, ph.options[seat]!, s.players[seat].cpu?.level ?? level))
        if (s.phase !== ph) return 'progress'
      }
      if (s.phase.type === 'response') return 'waitHuman'
      return 'progress'
    }
    case 'roundEnd':
      return 'roundEnd'
    case 'gameEnd':
      return 'gameEnd'
  }
}
