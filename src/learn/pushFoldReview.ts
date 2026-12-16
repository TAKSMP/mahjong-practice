// ReplayAnalyzer（押し引き）：リーチを受けた局面のあなたの打牌を、共通AIの押し引き判断と比べる。
// 結果（放銃した・和了った）ではなく、打牌した時点の情報だけで評価する。

import { evaluateDiscards } from '../engine/analysis'
import { displayName, type GameState } from '../engine/game'
import { decidePushFold } from '../engine/pushFold'
import { threats } from '../engine/safety'
import { kindLabel, kindOf, type Tile } from '../engine/tiles'

export interface PushFoldNote {
  kind: 'pushTooMuch' | 'foldTooMuch' | 'ok'
  text: string
}

/** 打牌する「前」の状態で呼ぶ */
export function reviewPushFold(s: GameState, tile: Tile): PushFoldNote | null {
  const me = s.players[0]
  if (me.riichi) return null
  const riichi = threats(s, 0).filter((t) => t.reason === 'riichi')
  if (!riichi.length) return null
  const evals = evaluateDiscards(s, 0, true, 'auto', 1)
  const pf = decidePushFold(s, 0, evals, riichi)
  const k = kindOf(tile)
  const chosen = pf.scores.find((x) => x.e.kind === k)
  if (!chosen) return null
  const best = pf.best
  const who = riichi.map((t) => displayName(s, t.seat)).join('・')
  const fold = pf.strategy === 'ベタオリ' || pf.strategy === '守備優先'
  if (fold && chosen.dealIn > best.dealIn + 0.03) {
    return { kind: 'pushTooMuch', text: `【押し引き】${who}のリーチに対して、AIの判断は「${pf.strategy}」でした。${kindLabel(k)}は危険度が高く、手の価値（約${Math.round(best.points / 100) * 100}点の見込み）に比べて押しすぎです。${kindLabel(best.e.kind)}なら放銃の危険がより小さくなります。` }
  }
  const attack = pf.strategy === '積極攻撃' || pf.strategy === '攻撃優先'
  if (attack && chosen.e.shanten > best.e.shanten && chosen.dealIn < best.dealIn) {
    return { kind: 'foldTooMuch', text: `【押し引き】AIの判断は「${pf.strategy}」でした。この手は押す価値がある（${pf.why[0] ?? ''}）のに、${kindLabel(k)}で手を崩して降りています。降りすぎかもしれません。` }
  }
  return { kind: 'ok', text: `【押し引き】${who}のリーチに対するAIの判断は「${pf.strategy}」。あなたの選択はそれに沿っています。` }
}
