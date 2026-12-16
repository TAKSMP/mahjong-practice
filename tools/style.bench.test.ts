// 雀風の検証：プロ雀士モデル（＋標準）を自動対局させ、行動の傾向（リーチ率・副露率・放銃率など）を比べる
// 実行：PROFILES=okada,shibukawa,sasaki,kurosawa GAMES=64 npx vitest run tools/style.bench.test.ts
import { it } from 'vitest'
import { createGame, nextRound, ranking, isOpen } from '../src/engine/game'
import { autoStep } from '../src/engine/controller'
import { DEFAULT_RULES } from '../src/engine/rules'
import { profileById } from '../src/engine/cpuProfiles'

const N = Number(process.env.GAMES ?? 32)
const LINEUP = (process.env.PROFILES ?? 'okada,shibukawa,sasaki,kurosawa').split(',')

it('style', () => {
  type S = { games: number; rank: number; rounds: number; win: number; winPts: number; dealIn: number; dealPts: number; riichi: number; firstRiichi: number; open: number; damaWin: number; top: number; last: number }
  const st: Record<string, S> = {}
  const get = (k: string) => (st[k] ??= { games: 0, rank: 0, rounds: 0, win: 0, winPts: 0, dealIn: 0, dealPts: 0, riichi: 0, firstRiichi: 0, open: 0, damaWin: 0, top: 0, last: 0 })
  for (let g = 0; g < N; g++) {
    const s = createGame({ ...DEFAULT_RULES, length: 'tonpuu' }, Number(process.env.SEED ?? 3000) + Math.floor(g / 4))
    const lv = [0, 1, 2, 3].map((i) => LINEUP[(i + g) % LINEUP.length])
    s.players.forEach((p, i) => {
      p.human = false
      const pr = profileById(lv[i])
      p.cpu = { profileId: pr.id, level: 'strong', name: pr.id, icon: '', color: '', pro: pr.pro }
    })
    let firstRiichiSeat = -1
    for (let guard = 0; guard < 20000; guard++) {
      if (firstRiichiSeat < 0) {
        const r = s.players.findIndex((p) => p.riichi)
        if (r >= 0) firstRiichiSeat = r
      }
      const r = autoStep(s, 'normal', [])
      if (r === 'roundEnd') {
        s.players.forEach((p, i) => {
          const x = get(lv[i])
          x.rounds++
          if (p.riichi) x.riichi++
          if (isOpen(p)) x.open++
        })
        if (firstRiichiSeat >= 0) get(lv[firstRiichiSeat]).firstRiichi++
        firstRiichiSeat = -1
        const res = s.roundResult
        for (const w of res?.wins ?? []) {
          const x = get(lv[w.winner])
          x.win++
          x.winPts += res!.scoreDelta[w.winner]
          if (!s.players[w.winner].riichi && !w.melds.some((m) => m.type !== 'ankan')) x.damaWin++
          if (w.from !== null) {
            const y = get(lv[w.from])
            y.dealIn++
            y.dealPts += -res!.scoreDelta[w.from]
          }
        }
        nextRound(s)
        continue
      }
      if (r === 'gameEnd') break
    }
    ranking(s).forEach((seat, i) => {
      const x = get(lv[seat])
      x.games++
      x.rank += i + 1
      if (i === 0) x.top++
      if (i === 3) x.last++
    })
  }
  const pct = (a: number, b: number) => ((a / Math.max(1, b)) * 100).toFixed(1).padStart(5) + '%'
  console.log('model      games avgRank  top%  last%  win%  dealIn% riichi% open%  firstRiichi% avgWin avgDeal')
  for (const [k, v] of Object.entries(st)) {
    console.log(
      k.padEnd(10), String(v.games).padStart(5), (v.rank / v.games).toFixed(2).padStart(7),
      pct(v.top, v.games), pct(v.last, v.games), pct(v.win, v.rounds), pct(v.dealIn, v.rounds), pct(v.riichi, v.rounds), pct(v.open, v.rounds),
      pct(v.firstRiichi, v.rounds), String(Math.round(v.winPts / Math.max(1, v.win))).padStart(6), String(Math.round(v.dealPts / Math.max(1, v.dealIn))).padStart(6),
    )
  }
}, 1_500_000)
