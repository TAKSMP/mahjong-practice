// 【10 フリテン】フリテンはルールで確定する情報。待ちは和了形として調べ、役のない待ちも含めて判定する。
import { shantenDetail, waitingKinds } from '../../engine/shanten'
import { evaluateWin } from '../../engine/yaku'
import { kindOf, type Kind } from '../../engine/tiles'
import { counts13, counts14, myDiscardKinds, options } from '../analyze'
import { kindText, waitName, waitShapes } from '../hand'
import type { CoachLine, CoachRule } from '../types'
import { winInputFor } from '../win'
import { calc, heur, mk, optLine, rule } from './common'

const kindsOfCounts = (c: number[]) => {
  const out: Kind[] = []
  c.forEach((n, k) => { for (let i = 0; i < n; i++) out.push(k) })
  return out
}

// MJ-10-001〜006 / 008：テンパイ中のフリテン
const furitenRule: CoachRule = {
  id: 'furiten.state',
  category: 'フリテン',
  difficulty: 1,
  importance: 5,
  timings: ['discard', 'tenpai', 'otherDiscard', 'manual'],
  condition: 'テンパイ中に、待ちの牌を自分で捨てている（鳴かれた捨て牌も含む）、または見逃し（同巡内・リーチ後）でフリテンになっているとき',
  exceptions: 'なし（ルールで確定）',
  cooldown: 0,
  catalogIds: ['MJ-10-001', 'MJ-10-002', 'MJ-10-003', 'MJ-10-004', 'MJ-10-005', 'MJ-10-006', 'MJ-10-008'],
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || shantenDetail(c.slice(), v.myMeldCount).best !== 0) return null
    const waits = waitingKinds(c.slice(), v.myMeldCount)
    if (waits.length === 0) return null
    const own = myDiscardKinds(ctx)
    const hit = waits.filter((w) => own.has(w))
    const temp = v.furitenTemp && !v.myRiichi
    const riichiF = v.furitenRiichi
    if (!hit.length && !temp && !riichiF) {
      // フリテンでないとき：多面張になったら再確認の解説だけ（重要度低）
      if (waits.length < 3 || ctx.timing === 'otherDiscard') return null
      return mk(this, {
        title: '多面張のフリテン確認',
        importance: 2,
        reason: rule(`待ちが${waits.length}種類（${waits.map(kindText).join('・')}）になりました。`),
        explain: [rule('待ちが増えたら、すべての待ちについて自分の捨て牌にないかを確認します。1つでも捨てていればロンはできません。'), rule('今はどの待ちも捨てていないので、フリテンではありません。')],
        dedupeKey: `furiten.multi:${waits.join(',')}`,
        catalogIds: ['MJ-10-008'],
      })
    }
    const ids = new Set<string>()
    const closedKinds = kindsOfCounts(c)
    const explain: CoachLine[] = []
    if (hit.length) {
      ids.add('MJ-10-001')
      explain.push(rule(`待ち ${waits.map(kindText).join('・')} のうち、${hit.map(kindText).join('・')} を自分で捨てています。`))
      if (waits.length >= 2) {
        ids.add('MJ-10-003')
        explain.push(rule(`1つでも待ちの牌を捨てていると、${waits.filter((w) => !hit.includes(w)).map(kindText).join('・') || 'ほかの待ち'}も含めて、すべての待ちでロンできません。`))
      }
      // 役のない待ちも含めて判定
      const yakuless = hit.filter((w) => !evaluateWin(winInputFor(v, closedKinds, w, false)) && !evaluateWin(winInputFor(v, [...closedKinds, w], w, true)))
      if (yakuless.length) {
        ids.add('MJ-10-006')
        explain.push(rule(`${yakuless.map(kindText).join('・')} は役がなく和了れない待ちですが、フリテンの判定には含まれます。`))
      }
    }
    if (temp) {
      ids.add('MJ-10-004')
      explain.push(rule('和了れる牌を見逃したので、同巡内フリテンです。このアプリでは、次に自分が牌を捨てると解除されます。'))
    }
    if (riichiF) {
      ids.add('MJ-10-005')
      explain.push(rule('リーチ後に和了れる牌を見逃したので、この局の終わりまでロンできません。'))
    }
    if (waits.length >= 3) ids.add('MJ-10-008')
    const tsumoOk = waits.filter((w) => !!evaluateWin(winInputFor(v, [...closedKinds, w], w, true)))
    ids.add('MJ-10-002')
    explain.push(rule(tsumoOk.length ? `ツモなら和了れます（役がある待ち：${tsumoOk.map(kindText).join('・')}）。` : '役がないので、ツモでも和了れません。'))
    if (!v.myRiichi && v.closed) explain.push(rule('このアプリのルールでは、フリテンのままでもリーチはできます（ロンはできません）。'))
    return mk(this, {
      title: 'フリテン',
      reason: rule(hit.length ? `待ちの ${hit.map(kindText).join('・')} が自分の捨て牌にあります。` : temp ? '和了れる牌を見逃しました。' : 'リーチ後に和了れる牌を見逃しました。'),
      explain,
      caution: [heur('待ちを変えられるなら、フリテンでない待ちに取り直すことも考えます。')],
      highlights: [{ role: 'danger', where: 'river', kinds: hit }],
      assess: 'info',
      dedupeKey: `furiten:${waits.join(',')}:${hit.join(',')}:${temp}:${riichiF}`,
      catalogIds: [...ids],
    })
  },
}

// MJ-10-007 / 009：待ちの選び直し
const furitenChoiceRule: CoachRule = {
  id: 'furiten.choice',
  category: 'フリテン',
  difficulty: 2,
  importance: 4,
  timings: ['draw', 'select', 'manual'],
  condition: 'テンパイに取る打牌が複数あり、フリテンになる待ちとならない待ちがあるとき',
  exceptions: 'リーチ中は待ちを変えられないので対象外',
  cooldown: 2,
  catalogIds: ['MJ-10-007', 'MJ-10-009'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const opts = options(ctx)
    const c14 = counts14(ctx)
    if (!opts || !c14) return null
    const tenpai = opts.filter((o) => o.shanten === 0 && o.waits)
    if (tenpai.length < 2) return null
    const fur = tenpai.filter((o) => o.furiten)
    const clean = tenpai.filter((o) => !o.furiten)
    if (!fur.length || !clean.length) return null
    const ids: string[] = []
    const explain: CoachLine[] = []
    // 007：今のテンパイ（ツモ前の13枚）がフリテンで、待ちを変えれば解消できる
    if (v.drawn !== null) {
      const before = c14.slice()
      before[kindOf(v.drawn)]--
      if (shantenDetail(before.slice(), v.myMeldCount).best === 0) {
        const ws = waitingKinds(before.slice(), v.myMeldCount)
        if (ws.some((w) => myDiscardKinds(ctx).has(w))) {
          ids.push('MJ-10-007')
          explain.push(rule(`ツモる前の待ち（${ws.map(kindText).join('・')}）はフリテンでしたが、打牌しだいでフリテンでない待ちに変えられます。`))
        }
      }
    }
    ids.push('MJ-10-009')
    const fBest = [...fur].sort((a, b) => b.acceptTotal - a.acceptTotal)[0]
    const cBest = [...clean].sort((a, b) => b.acceptTotal - a.acceptTotal)[0]
    const shapeOf = (kind: Kind) => {
      const cc = c14.slice()
      cc[kind]--
      return waitName(waitShapes(cc, v.myMeldCount, v.visibleOutside))
    }
    explain.push(calc(`フリテンの待ち：${optLine(fBest)}（${shapeOf(fBest.kind)}）`), calc(`フリテンでない待ち：${optLine(cBest)}（${shapeOf(cBest.kind)}）`))
    explain.push(rule('フリテンの待ちはロンできず、ツモでしか和了れません。'))
    return mk(this, {
      title: 'フリテンの待ちと、フリテンでない待ち',
      reason: calc('テンパイに取る打牌によって、フリテンになるかどうかが変わります。'),
      explain,
      why: [heur('枚数の多いフリテンの多面張（ツモのみ）と、枚数の少ないフリテンでない待ち（ロンもできる）を比べます。リーチするか、点数、巡目でも変わります。')],
      highlights: [{ role: 'recommend', where: 'hand', kinds: [cBest.kind] }, { role: 'danger', where: 'hand', kinds: [fBest.kind] }],
      dedupeKey: `furiten.choice:${fBest.kind}:${cBest.kind}`,
      catalogIds: ids,
    })
  },
}

export const FURITEN_RULES: CoachRule[] = [furitenRule, furitenChoiceRule]

