// 強さの検証：席を回しながら CPU 同士を自動対局させ、強さごとの平均順位などを比べる
// 実行：npx vitest run tools/strength.bench.ts（通常のテストには含めない）
import { it } from 'vitest'
import { createGame, ranking } from '../src/engine/game'
import { autoStep } from '../src/engine/controller'
import { DEFAULT_RULES } from '../src/engine/rules'
import type { CpuLevel } from '../src/engine/ai'

const N = Number(process.env.GAMES ?? 24)
const LINEUP = (process.env.LINEUP ?? 'strong,normal,weak,normal').split(',') as CpuLevel[]

it('strength', () => {
  const stat: Record<string, { n: number; rank: number; win: number; deal: number; rounds: number }> = {}
  for (let g = 0; g < N; g++) {
    const s = createGame({ ...DEFAULT_RULES, length: 'tonpuu' }, Number(process.env.SEED ?? 1000) + Math.floor(g / 4))
    // 同じ配牌（シード）で、席を回して偏りを減らす
    const rot = g % 4
    const lv = [0, 1, 2, 3].map((i) => LINEUP[(i + rot) % 4])
    s.players.forEach((p, i) => {
      p.human = false
      p.cpu = { profileId: 'standard', level: lv[i], name: lv[i], icon: '', color: '', pro: false }
    })
    let guard = 0
    while (guard++ < 20000) {
      const r = autoStep(s, 'normal', [])
      if (r === 'roundEnd') {
        for (const w of s.roundResult?.wins ?? []) {
          stat[lv[w.winner]] ??= { n: 0, rank: 0, win: 0, deal: 0, rounds: 0 }
          stat[lv[w.winner]].win++
          if (w.from !== null) {
            stat[lv[w.from]] ??= { n: 0, rank: 0, win: 0, deal: 0, rounds: 0 }
            stat[lv[w.from]].deal++
          }
        }
        nextRoundFn(s)
        continue
      }
      if (r === 'gameEnd') break
    }
    const rk = ranking(s)
    rk.forEach((seat, i) => {
      const k = lv[seat]
      stat[k] ??= { n: 0, rank: 0, win: 0, deal: 0, rounds: 0 }
      stat[k].n++
      stat[k].rank += i + 1
    })
  }
  for (const [k, v] of Object.entries(stat)) console.log(k.padEnd(7), 'games', v.n, 'avgRank', (v.rank / v.n).toFixed(2), 'wins', v.win, 'dealIns', v.deal)
}, 1_200_000)

import { nextRound as nextRoundFn } from '../src/engine/game'
