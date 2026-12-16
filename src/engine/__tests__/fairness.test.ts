// CPU が見えない情報（他家の手牌・山の並び・裏ドラ）を使っていないことの確認
import { describe, expect, it } from 'vitest'
import { createGame, doraIndicators } from '../game'
import { autoStep } from '../controller'
import { cpuTurnAction, cpuCallAction } from '../ai'
import { evaluateDiscards } from '../analysis'
import { cpuThink } from '../telepathy'

/** seat から見えない牌（他家の手牌・ツモ山の未来・裏ドラ）を入れ替える */
function scramble(s: ReturnType<typeof createGame>, seat: number, salt: number) {
  const visibleDora = new Set(doraIndicators(s).map((t) => s.wall.indexOf(t)))
  // 見えない位置：まだ引かれていない山（表示中のドラ表示牌を除く）＋他家の手牌
  const slots: { get: () => number; set: (t: number) => void }[] = []
  for (let i = s.drawIndex; i < s.wall.length; i++) {
    if (visibleDora.has(i)) continue
    const idx = i
    slots.push({ get: () => s.wall[idx], set: (t) => (s.wall[idx] = t) })
  }
  s.players.forEach((p, i) => {
    if (i === seat) return
    p.hand.forEach((_, j) => slots.push({ get: () => p.hand[j], set: (t) => (p.hand[j] = t) }))
  })
  const tiles = slots.map((x) => x.get())
  let r = salt * 7919 + 1
  for (let i = tiles.length - 1; i > 0; i--) {
    r = (r * 1103515245 + 12345) & 0x7fffffff
    const j = r % (i + 1)
    ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
  }
  slots.forEach((x, i) => x.set(tiles[i]))
  // 他家の drawn は手牌に含まれる牌を指すので、手牌の最後の牌に合わせる
  s.players.forEach((p, i) => {
    if (i !== seat && p.drawn !== null) p.drawn = p.hand[p.hand.length - 1]
  })
}

describe('公平性：CPUは公開情報と自分の手牌だけで判断する', () => {
  for (const level of ['weak', 'normal', 'strong'] as const) {
    it(`打牌・評価・心の声が、見えない牌を入れ替えても変わらない（${level}）`, () => {
      let checked = 0
      for (const seed of [2, 5, 8]) {
        const s = createGame(undefined, seed)
        for (let step = 0; step < 300 && checked < 60; step++) {
          if (s.phase.type === 'action') {
            const seat = s.turn
            const a1 = cpuTurnAction(s, seat, level)
            const e1 = evaluateDiscards(s, seat, true, 'auto', 2).map((e) => [e.tile, e.value, e.danger.score])
            const t1 = cpuThink(s, seat, level).lines.join('')
            const copy = structuredClone(s)
            scramble(copy, seat, step + seed)
            expect(cpuTurnAction(copy, seat, level)).toEqual(a1)
            expect(evaluateDiscards(copy, seat, true, 'auto', 2).map((e) => [e.tile, e.value, e.danger.score])).toEqual(e1)
            expect(cpuThink(copy, seat, level).lines.join('')).toBe(t1)
            checked++
          }
          if (s.phase.type === 'response') {
            const ph = s.phase
            for (let seat = 0; seat < 4; seat++) {
              const o = ph.options[seat]
              if (!o) continue
              const c1 = cpuCallAction(s, seat, o, level)
              const copy = structuredClone(s)
              scramble(copy, seat, step)
              const ph2 = copy.phase as typeof ph
              expect(cpuCallAction(copy, seat, ph2.options[seat]!, level)).toEqual(c1)
            }
          }
          const r = autoStep(s, level, [])
          if (r === 'roundEnd' || r === 'gameEnd') break
        }
      }
      expect(checked).toBeGreaterThan(20)
    })
  }
})
