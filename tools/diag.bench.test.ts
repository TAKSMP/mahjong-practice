import { it } from 'vitest'
import { createGame, nextRound, isOpen } from '../src/engine/game'
import { autoStep } from '../src/engine/controller'
import { DEFAULT_RULES } from '../src/engine/rules'
import type { CpuLevel } from '../src/engine/ai'
it('diag', () => {
  const st: Record<string, Record<string, number>> = {}
  const inc = (l: string, k: string, n = 1) => { st[l] ??= {}; st[l][k] = (st[l][k] ?? 0) + n }
  for (let g = 0; g < Number(process.env.GAMES ?? 16); g++) {
    const s = createGame({ ...DEFAULT_RULES, length: 'tonpuu' }, Number(process.env.SEED ?? 2000) + Math.floor(g / 4))
    const lv: CpuLevel[] = [0, 1, 2, 3].map((i) => (['strong', 'normal', 'strong', 'normal'] as CpuLevel[])[(i + g) % 4])
    s.players.forEach((p, i) => { p.human = false; p.cpu = { profileId: 'standard', level: lv[i], name: '', icon: '', color: '', pro: false } })
    for (let guard = 0; guard < 20000; guard++) {
      const r = autoStep(s, 'normal', [])
      if (r === 'roundEnd') {
        s.players.forEach((p, i) => { inc(lv[i], 'rounds'); if (p.riichi) inc(lv[i], 'riichi'); if (isOpen(p)) inc(lv[i], 'open') })
        for (const w of s.roundResult?.wins ?? []) { inc(lv[w.winner], 'win'); inc(lv[w.winner], 'pts', w.result.base); if (w.from !== null) inc(lv[w.from], 'dealin') }
        if (s.roundResult?.type === 'draw') s.roundResult.tenpai.forEach((t, i) => t && inc(lv[i], 'tenpaiDraw'))
        nextRound(s); continue
      }
      if (r === 'gameEnd') break
    }
  }
  console.log(JSON.stringify(st))
}, 600000)
