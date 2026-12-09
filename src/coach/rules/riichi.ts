// 【09 リーチ・ダマテン】リーチできる局面で、待ち・打点（ダマ／リーチ）・巡目・順位を並べる。
// リーチの有利不利は経験則なので断定しない。点数・条件はルールと計算で示す。
import { calcPayment, evaluateWin } from '../../engine/yaku'
import type { Kind } from '../../engine/tiles'
import { counts14, myDiscardKinds } from '../analyze'
import { kindText, waitName, waitShapes } from '../hand'
import type { CoachLine, CoachRule } from '../types'
import { winInputFor } from '../win'
import { calc, heur, mk, rule } from './common'

interface Cand {
  kind: Kind
  waits: Kind[]
  left: number
  name: string
  good: boolean
  furiten: boolean
  damaRon: number
  riichiRon: number
  riichiTsumoHan: number
}

const riichiRule: CoachRule = {
  id: 'riichi.judge',
  category: 'リーチ・ダマテン判断',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: 'リーチできるとき（門前・テンパイ・1000点以上・山が4枚以上）',
  exceptions: '既にリーチ中は対象外。リーチ・ダマの選択は経験則で、正解を断定しない',
  cooldown: 0,
  catalogIds: ['MJ-09-001', 'MJ-09-002', 'MJ-09-003', 'MJ-09-004', 'MJ-09-005', 'MJ-09-006', 'MJ-09-007', 'MJ-09-008', 'MJ-09-009', 'MJ-09-010', 'MJ-09-011'],
  detect(ctx) {
    const v = ctx.view
    const o = v.turnOpts
    if (!o || !o.riichiKinds.length || v.myRiichi) return null
    const c14 = counts14(ctx)
    if (!c14) return null
    const own = myDiscardKinds(ctx)
    const cands: Cand[] = o.riichiKinds.map((k) => {
      const c = c14.slice()
      c[k]--
      const ws = waitShapes(c.slice(), v.myMeldCount, v.visibleOutside)
      const closed: Kind[] = []
      c.forEach((n, kk) => { for (let i = 0; i < n; i++) closed.push(kk) })
      let damaRon = 0, riichiRon = 0, riichiTsumoHan = 0
      for (const w of ws) {
        const d = evaluateWin(winInputFor(v, closed, w.kind, false, false))
        const r = evaluateWin(winInputFor(v, closed, w.kind, false, true))
        const t = evaluateWin(winInputFor(v, [...closed, w.kind], w.kind, true, true))
        if (d) damaRon = Math.max(damaRon, calcPayment(d.base, v.isDealer, false, 0).ron!)
        if (r) riichiRon = Math.max(riichiRon, calcPayment(r.base, v.isDealer, false, 0).ron!)
        if (t) riichiTsumoHan = Math.max(riichiTsumoHan, t.han)
      }
      const name = waitName(ws)
      return {
        kind: k,
        waits: ws.map((w) => w.kind),
        left: ws.reduce((a, b) => a + b.left, 0),
        name,
        good: ws.length >= 2 && name !== 'シャンポン',
        furiten: ws.some((w) => own.has(w.kind)) || ws.some((w) => w.kind === k),
        damaRon,
        riichiRon,
        riichiTsumoHan,
      }
    })
    cands.sort((a, b) => Number(a.furiten) - Number(b.furiten) || Number(b.good) - Number(a.good) || b.left - a.left || b.riichiRon - a.riichiRon)
    const c = cands[0]
    const ids = new Set(['MJ-09-004', 'MJ-09-010', 'MJ-09-011'])
    const lines: CoachLine[] = cands.slice(0, 3).map((x) => calc(`${kindText(x.kind)}切り：${x.name}待ち ${x.waits.map(kindText).join('・')}（残り${x.left}枚）${x.furiten ? '・フリテン' : ''}、ダマのロン ${x.damaRon ? `${x.damaRon}点` : '役なし'}、リーチのロン ${x.riichiRon}点`))
    const why: CoachLine[] = []
    const caution: CoachLine[] = []
    const otherRiichi = v.players.filter((p) => p.seat !== 0 && p.riichi).length
    if (c.good && !otherRiichi) {
      ids.add('MJ-09-001')
      why.push(heur('先制の良形テンパイです。一般にリーチが有力とされ、リーチのみの手でもリーチの候補になります。'))
    }
    if (!c.good) {
      ids.add('MJ-09-002')
      why.push(heur(`${c.name}待ち（残り${c.left}枚）の愚形です。巡目・残り枚数・打点・良い形への手変わりで、リーチかダマかを比べます。`))
      if (v.turn <= 8) {
        ids.add('MJ-09-005')
        caution.push(heur('序盤なら、良い形への手変わりを待つ選択もあります。ただしその間に他家に先制される危険があります。'))
      }
    }
    if (v.isDealer) {
      ids.add('MJ-09-003')
      why.push(heur('親のリーチは、和了の点数が1.5倍になり、連荘にもつながるため価値が高いです。'))
    }
    why.push(heur('リーチは打点が上がり裏ドラ・一発の可能性がつく一方、他家が守りに入るので出和了りが減ります。'))
    const mangan = v.isDealer ? 12000 : 8000
    if (c.damaRon >= mangan) {
      ids.add('MJ-09-006')
      why.push(heur(`ダマでも${c.damaRon}点（満貫以上）あります。リーチで増える点数・出和了りやすさ・順位を比べると、ダマも有力です。`))
    }
    if (v.allLast && c.damaRon > 0) {
      const top = Math.max(...v.players.filter((p) => p.seat !== 0).map((p) => p.score))
      if (v.players[0].score + c.damaRon > top) {
        ids.add('MJ-09-007')
        why.push(calc(`オーラスで、ダマのロン${c.damaRon}点でも和了ればトップ（今${v.players[0].score}点、相手の最高${top}点）。リーチ不要の可能性があります。`))
      }
    }
    if (v.wallLeft <= 18 && c.left <= 3 && !c.good) {
      ids.add('MJ-09-008')
      caution.push(heur(`山の残り${v.wallLeft}枚、待ちの残り${c.left}枚。終盤の愚形のリーチは慎重に判断します。`))
    }
    if (otherRiichi) {
      ids.add('MJ-09-009')
      caution.push(heur('他家がリーチしています（追っかけリーチ）。待ちの良さ・打点・宣言牌が相手に危険かどうかを比べます。'))
    }
    caution.push(rule('ダマなら危険な牌を引いたときに降りられます。リーチ後は、原則としてツモ切りしかできません。'))
    const checks = [
      `供託1000点（持ち点${v.players[0].score}点）`,
      `山の残り${v.wallLeft}枚（4枚以上必要）`,
      '門前',
      c.furiten ? 'フリテン（ロン不可、ツモのみ）' : 'フリテンなし',
      `和了牌の残り${c.left}枚`,
    ]
    const numbers = [rule(`リーチの条件：${checks.join('・')}`)]
    return mk(this, {
      title: 'リーチか、ダマか',
      reason: calc(`リーチできます（${o.riichiKinds.map(kindText).join('・')} 切り）。`),
      explain: lines,
      why,
      numbers,
      caution,
      highlights: [{ role: 'recommend', where: 'hand', kinds: [c.kind] }],
      dedupeKey: `riichi:${v.roundNo}:${o.riichiKinds.join(',')}`,
      catalogIds: [...ids],
    })
  },
}

export const RIICHI_RULES: CoachRule[] = [riichiRule]
