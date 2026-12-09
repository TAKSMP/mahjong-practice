// 【15 押し引き】【16-004〜007 単騎待ちの選択】
// 押し引きに正解は一つではない。ここでは「判断材料の整理」と「降りる／押す場合の比較」を示し、断定しない。
// 点数・順位の変化は計算（calc）、押し・降りの目安は経験則（heuristic）として区別する。
import { shanten as shantenOf, shantenChiitoi } from '../../engine/shanten'
import { isDragon, isHonor, kindOf, numOf, type Kind } from '../../engine/tiles'
import { counts14, options } from '../analyze'
import { genbutsuKinds, riichiSeq, SEAT_NAME, sequenceChance, threats } from '../defense'
import { countsOf, kindText, kindsText, waitShapes, type DiscardOption } from '../hand'
import { dealInDelta, myRankIn, scoresOf, add } from '../standing'
import type { CoachLine, CoachRule, Highlight } from '../types'
import type { CoachContext, CoachView } from '../view'
import { valueWaits } from '../win'
import { calc, heur, mk, rule, shText } from './common'

const kindsOfCounts = (c: number[]): Kind[] => c.flatMap((n, k) => new Array(n).fill(k) as Kind[])

/** 打点の見込み（ドラ・赤・役牌・タンヤオ・門前）。あくまで目安 */
function estHan(v: CoachView): { han: number; parts: string[] } {
  const all = [...v.handKinds, ...v.myMelds.flatMap((m) => m.kinds)]
  const parts: string[] = []
  let han = 0
  const dora = all.filter((k) => v.doraKinds.includes(k)).length
  if (dora) (han += dora), parts.push(`ドラ${dora}`)
  if (v.myAka) (han += v.myAka), parts.push(`赤${v.myAka}`)
  const c = countsOf(all)
  const yh = [31, 32, 33, 27 + v.roundWind, 27 + v.seatWind].filter((k, i, a) => a.indexOf(k) === i && c[k] >= 2)
  if (yh.length) (han += 1), parts.push(`役牌（${kindsText(yh)}）`)
  if (all.every((k) => k < 27 && numOf(k) >= 2 && numOf(k) <= 8) && (v.closed || v.rules.kuitan)) (han += 1), parts.push('タンヤオ')
  if (v.closed) (han += 1), parts.push('門前（リーチ・ツモ）')
  return { han, parts }
}

interface SelfEval {
  best: DiscardOption
  sh: number
  /** テンパイのとき */
  tenpai?: { waits: Kind[]; left: number; good: boolean; names: string; value: number; valueText: string }
  est: ReturnType<typeof estHan>
}

function selfEval(ctx: CoachContext): SelfEval | null {
  const v = ctx.view
  const c14 = counts14(ctx)
  const opts = options(ctx)
  if (!c14 || !opts || !opts.length) return null
  const best = opts[0]
  const est = estHan(v)
  const out: SelfEval = { best, sh: best.shanten, est }
  if (best.shanten === 0 && best.waits) {
    const c = c14.slice()
    c[best.kind]--
    const ws = waitShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    const vals = valueWaits(v, kindsOfCounts(c), ws.map((w) => w.kind))
    const value = Math.max(0, ...vals.map((x) => (x.ron ? x.ronPoints : x.tsumoPoints)))
    const left = ws.reduce((a, w) => a + w.left, 0)
    const names = [...new Set(ws.flatMap((w) => w.shapes))].join('・')
    out.tenpai = { waits: ws.map((w) => w.kind), left, good: ws.length >= 2 && !ws.every((w) => w.shapes.includes('シャンポン')) && left >= 4, names, value, valueText: value ? `${value}点` : '役なし（ツモのみ・または役が必要）' }
  }
  return out
}

const attackers = (v: CoachView) => {
  const th = threats(v)
  return { riichi: th.riichi, all: [...th.riichi, ...th.melded] }
}
const safeToAll = (v: CoachView, k: Kind, seats: number[]) => seats.every((s) => genbutsuKinds(v, s).has(k))

/** 自分の今までの打牌のうち、リーチ後に「その時点で現物ではなかった」牌の数 */
function pushedCount(v: CoachView, seat: number): number {
  const rs = riichiSeq(v.players[seat])
  if (rs === null) return 0
  const own = new Set(v.players[seat].discards.map((d) => d.kind))
  let n = 0
  for (const d of v.players[0].discards) {
    if (d.seq <= rs) continue
    const passed = v.players.some((q) => q.seat !== seat && q.seat !== 0 && q.discards.some((e) => e.seq > rs && e.seq < d.seq && e.kind === d.kind))
    const prevMine = v.players[0].discards.some((e) => e.seq > rs && e.seq < d.seq && e.kind === d.kind)
    if (!own.has(d.kind) && !passed && !prevMine) n++
  }
  return n
}

const MANGAN = 8000
const DEALER_MANGAN = 12000

// ---------- 押し引きの整理（draw） ----------
const judgeRule: CoachRule = {
  id: 'push.judge',
  category: '押し引き',
  difficulty: 2,
  importance: 4,
  timings: ['draw', 'manual'],
  condition: '他家がリーチしていて、自分がリーチしていないとき、自分の手の状態（シャンテン・待ち・打点）と状況（巡目・親・順位）をまとめる',
  exceptions: '押す・降りるの断定はしない。自分がツモ和了できるときは対象外',
  cooldown: 2,
  catalogIds: ['MJ-15-001', 'MJ-15-002', 'MJ-15-003', 'MJ-15-004', 'MJ-15-005', 'MJ-15-006', 'MJ-15-007', 'MJ-15-008', 'MJ-15-009', 'MJ-15-010', 'MJ-15-011'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.turnOpts?.tsumo) return null
    const at = attackers(v)
    if (!at.riichi.length) return null
    const ev = selfEval(ctx)
    if (!ev) return null
    const opts = options(ctx)!
    const ids = new Set(['MJ-15-001', 'MJ-15-011'])
    const lines: CoachLine[] = []
    const numbers: CoachLine[] = []
    const compare: CoachLine[] = []
    const caution: CoachLine[] = [rule('過去に危険牌を押したかどうかは、今回の判断の理由になりません。局面ごとに、その時点の情報で再評価します。')]
    const hi: Highlight[] = []
    const dealerAtk = at.riichi.includes(v.dealerSeat) || at.all.includes(v.dealerSeat)
    const atkNames = at.all.map((s) => SEAT_NAME[s]).join('・')

    // 自分の状態
    lines.push(calc(`自分：${shText(ev.sh)}${ev.tenpai ? `（待ち ${kindsText(ev.tenpai.waits)}・${ev.tenpai.names}・残り${ev.tenpai.left}枚）` : ''}、${v.turn}巡目、山の残り${v.wallLeft}枚、${v.isDealer ? '親' : '子'}、${v.rank}位。`))
    lines.push(calc(`相手：${atkNames}${at.riichi.length >= 2 ? '（2軒以上のリーチ）' : ''}${dealerAtk ? '（親を含む）' : ''}`))
    if (ev.tenpai) lines.push(calc(`想定打点（ロン）：${ev.tenpai.valueText}`))
    else lines.push(heur(`打点の見込み：${ev.est.parts.length ? ev.est.parts.join('・') : '見込みなし'}（約${ev.est.han}翻・目安）`))

    const cheap = ev.tenpai ? ev.tenpai.value > 0 && ev.tenpai.value < 3900 : ev.est.han <= 2
    const bigThreshold = v.isDealer ? 5800 : 3900
    const mangan = v.isDealer ? DEALER_MANGAN : MANGAN

    // 押し候補（002）
    if (ev.tenpai && ev.tenpai.good && (ev.tenpai.value >= mangan || (v.isDealer && ev.tenpai.value >= 5800) || (!v.isDealer && ev.tenpai.value >= bigThreshold))) {
      ids.add('MJ-15-002')
      compare.push(heur(`押し候補：${ev.tenpai.value >= mangan ? '満貫以上' : v.isDealer ? '親の高打点' : '子の3900点以上'}の${ev.tenpai.names}待ちテンパイです。ただし、押すことが絶対の条件ではありません。`))
    }
    // 安全牌でテンパイ維持（003）／回し打ち（010）
    const safeTen = opts.filter((o) => o.shanten === 0 && safeToAll(v, o.kind, at.riichi))
    if (ev.sh === 0 && safeTen.length) {
      ids.add('MJ-15-003')
      compare.push(calc(`安全牌でテンパイを維持できる打牌：${safeTen.map((o) => `${kindText(o.kind)}切り（受け入れ${o.acceptTotal}枚）`).join('、')}`))
      hi.push({ role: 'safe', where: 'hand', kinds: safeTen.map((o) => o.kind) })
    }
    const safeOpts = opts.filter((o) => safeToAll(v, o.kind, at.riichi))
    if (safeOpts.length && !safeToAll(v, ev.best.kind, at.riichi)) {
      const s = safeOpts[0]
      ids.add('MJ-15-010')
      compare.push(calc(`回し打ち：最も効率のよい${kindText(ev.best.kind)}切りは${shText(ev.best.shanten)}・受け入れ${ev.best.acceptTotal}枚。安全な${kindText(s.kind)}切りは${shText(s.shanten)}・受け入れ${s.acceptTotal}枚です。`))
      hi.push({ role: 'safe', where: 'hand', kinds: [s.kind] })
    }

    // 降り候補（004/005）
    const th = (ev.tenpai?.value ?? 0)
    if (!ev.tenpai) {
      if (ev.sh >= 2 && cheap) (ids.add('MJ-15-004'), compare.push(heur('降り候補：安手の2シャンテン以上で、リーチに押すと割に合いにくい形です。')))
      else if (ev.sh === 1 && cheap && (ev.best.goodShapeTotal ?? 0) < 8) (ids.add('MJ-15-004'), compare.push(heur('降り候補：安手で、愚形が残る1シャンテンです。')))
      if ((dealerAtk && cheap) || at.riichi.length >= 2) (ids.add('MJ-15-005'), compare.push(heur(`降り候補：${at.riichi.length >= 2 ? '2軒リーチに対して、ノーテン' : '親リーチに対して、安手のノーテン'}です。`)))
    } else if (th > 0 && th <= 1300 && ev.tenpai && !ev.tenpai.good) {
      ids.add('MJ-15-005')
      compare.push(heur('1000点程度の愚形テンパイです。リーチに対して押す利益が小さい場合があります。'))
    }

    // 守備を重視する材料（007）／押す価値（008）
    const sc = scoresOf(v)
    const loss = dealerAtk ? DEALER_MANGAN : MANGAN
    const after = myRankIn(v, add(sc, dealInDelta(v, at.riichi[0], loss / (v.dealerSeat === at.riichi[0] ? 6 : 4))))
    const factors: string[] = []
    if (v.rank === 1) factors.push('トップ目です')
    if (after === 4 && v.rank !== 4) factors.push(`満貫（${loss}点）に放銃すると${v.rank}位から4位に落ちます`)
    if (ev.tenpai && v.turn >= 12 && ev.tenpai.left <= 3) factors.push(`終盤で待ちの残りが${ev.tenpai.left}枚と少ないです`)
    if (!v.closed && ev.tenpai && ev.tenpai.value >= mangan) factors.push('副露した高打点の手です')
    if (factors.length) (ids.add('MJ-15-007'), compare.push(heur(`守備を重視する材料：${factors.join('／')}。`)))
    const pushFactors: string[] = []
    if (ev.sh <= 1 && ev.tenpai?.value && ev.tenpai.value >= mangan) pushFactors.push('高打点の手です')
    if (v.allLast && v.rank >= 3) pushFactors.push('オーラスで、和了しないと順位を上げられません')
    if (ev.sh === 1 && ev.est.han >= 4) pushFactors.push('高打点が見込める1シャンテンです')
    if (pushFactors.length) (ids.add('MJ-15-008'), compare.push(heur(`押す価値も比べる材料：${pushFactors.join('／')}。`)))

    // 放銃の比較（009）
    if (ev.sh <= 1) {
      ids.add('MJ-15-009')
      const target = at.riichi[0]
      const base = 2000
      const pay = dealInDelta(v, target, base)[target]
      caution.push(calc(`放銃の失点：${SEAT_NAME[target]}が${v.dealerSeat === target ? '親' : '子'}の満貫なら${pay}点。${v.dealerSeat === target ? '親への放銃は、同じ翻・符でも子の約1.5倍の失点になります。' : '親なら12000点で、子の1.5倍になります。'}`))
      numbers.push(calc(`${shText(ev.sh)}とテンパイの差：テンパイなら、和了のほかにノーテン罰符（最大3000点）の差も出ます。1シャンテンは、あと${ev.best.acceptTotal}枚の受け入れがテンパイに必要です。`))
    }

    // 6：1000点愚形テンパイで危険牌を引いた
    if (v.drawn !== null && !v.turnOpts?.tsumo) {
      const dk = kindOf(v.drawn)
      const c13 = countsOf(v.hand.filter((t) => t !== v.drawn).map(kindOf))
      if (shantenOf(c13.slice(), v.myMeldCount) === 0 && !safeToAll(v, dk, at.riichi)) {
        const ws = waitShapes(c13.slice(), v.myMeldCount, v.visibleOutside)
        const vals = valueWaits(v, kindsOfCounts(c13), ws.map((w) => w.kind))
        const val = Math.max(0, ...vals.map((x) => (x.ron ? x.ronPoints : x.tsumoPoints)))
        const good = ws.length >= 2
        if (val > 0 && val <= 1300 && !good) {
          ids.add('MJ-15-006')
          compare.push(heur(`ツモってきた${kindText(dk)}は、リーチ者の現物ではありません。1000点程度の愚形テンパイなので、危険牌を押さずに撤退する選択も検討します。`))
          hi.push({ role: 'danger', where: 'hand', kinds: [dk] })
        }
      }
    }

    if (compare.length === 0 && !numbers.length) {
      // 材料が少ないときは整理だけにする
      if (!ev.tenpai && ev.sh >= 2) compare.push(heur('押すにも降りるにも材料が揃っていない局面です。現物・スジ・壁（守備のポップアップ）を確認して、安全な牌を残しておきます。'))
    }
    return mk(this, {
      title: '押し引きの整理',
      importance: ev.sh <= 1 || factors.length ? 4 : 3,
      reason: calc(`${atkNames}が攻めています。自分は${shText(ev.sh)}です。`),
      explain: lines,
      compare,
      numbers,
      caution: [...caution, heur('押し引きは、手の価値・待ち・巡目・順位・相手の打点を合わせた判断です。ここに挙げた目安は、押すか降りるかを断定するものではありません。')],
      highlights: hi,
      dedupeKey: `push.judge:${at.all.join(',')}:${ev.sh}:${ev.best.kind}:${v.turn}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 打牌前の警告（select / discard） ----------
const selectRule: CoachRule = {
  id: 'push.select',
  category: '押し引き',
  difficulty: 3,
  importance: 3,
  timings: ['select'],
  condition: 'リーチ者がいて、自分が現物でない牌を選んだとき、押しの損得（安手での連続押しなど）を警告する',
  exceptions: '手が十分に高く、テンパイ・好形一向聴の場合は警告ではなく情報として示す',
  cooldown: 1,
  catalogIds: ['MJ-15-012', 'MJ-15-011'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || ctx.tile === undefined) return null
    const at = attackers(v)
    if (!at.riichi.length) return null
    const k = kindOf(ctx.tile)
    if (safeToAll(v, k, at.riichi)) return null
    const ev = selfEval(ctx)
    if (!ev) return null
    const pushed = Math.max(...at.riichi.map((s) => pushedCount(v, s)))
    const cheap = ev.tenpai ? ev.tenpai.value < 3900 : ev.est.han <= 2
    if (!(ev.sh === 1 && cheap) && !(ev.sh >= 2 && cheap) && pushed < 2) return null
    const lines: CoachLine[] = [calc(`選んだ${kindText(k)}は、リーチ者の現物ではありません。自分は${shText(ev.sh)}です。`)]
    if (pushed >= 1) lines.push(calc(`この局、リーチ後に現物でない牌をすでに${pushed}枚切っています（これで${pushed + 1}枚目）。`))
    return mk(this, {
      title: `${kindText(k)}を押す前に`,
      assess: 'info',
      reason: heur('安手のまま、危険牌を続けて押す損失を確認します。'),
      explain: lines,
      caution: [
        heur(`安手の${shText(ev.sh)}で危険牌を複数枚押すと、放銃のリスクに見合わないことがあります。ただし、手が高い・待ちが良い場合は押す価値もあります。`),
        rule('過去に危険牌を押したことは、今回押す理由になりません。局面ごとに再評価します。'),
      ],
      highlights: [{ role: 'danger', where: 'hand', kinds: [k] }],
      dedupeKey: `push.select:${k}:${v.turn}`,
      catalogIds: ['MJ-15-012', 'MJ-15-011'],
    })
  },
}

// ---------- 単騎待ちの選択（16-004〜007） ----------
function chuuLabel(v: CoachView, k: Kind): { tags: string[]; easy: boolean } {
  const tags: string[] = []
  let easy = false
  const outside = v.visibleOutside[k]
  const myWind = 27 + v.seatWind
  const rWind = 27 + v.roundWind
  const elsewhere = v.players.slice(1).flatMap((p) => p.discards.map((d) => d.kind))
  if (isHonor(k)) {
    if (outside === 1) (tags.push('1枚切れの字牌（出やすい場合があります）'), (easy = true))
    if (k >= 27 && k <= 30 && k !== myWind && k !== rWind && !isDragon(k)) (tags.push('オタ風（出やすい場合があります）'), (easy = true))
    if ((isDragon(k) || k === myWind || k === rWind) && outside === 0) tags.push('生牌の役牌（他家が対子で持っている可能性もあります）')
  } else {
    const n = numOf(k)
    if ((n === 1 && elsewhere.includes(k + 3)) || (n === 9 && elsewhere.includes(k - 3))) (tags.push('スジの1・9（出やすい場合があります）'), (easy = true))
    const ch = sequenceChance(v, k)
    if (ch.noChance || ch.oneChance || ch.blockedBy.length) (tags.push('壁の周辺（他家が使いにくく、出やすい場合があります）'), (easy = true))
    if (v.doraKinds.includes(k)) tags.push('ドラ単騎（打点は高いが、出にくい傾向）')
    if (n >= 2 && n <= 8 && !v.doraKinds.includes(k)) tags.push('中張牌（他家に利用されやすい場合があります）')
  }
  return { tags, easy }
}

const tankiRule: CoachRule = {
  id: 'tanki.choice',
  category: '単騎待ちの選択',
  difficulty: 3,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: 'テンパイになる打牌のうち、単騎待ちを選べるとき、残り枚数と出やすさを比べる',
  exceptions: '単騎が唯一のテンパイ形のときは比較せず、待ちの特徴だけを示す。出やすさは経験則',
  cooldown: 2,
  catalogIds: ['MJ-16-004', 'MJ-16-005', 'MJ-16-006', 'MJ-16-007'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.turnOpts?.tsumo) return null
    const c14 = counts14(ctx)
    const opts = options(ctx)
    if (!c14 || !opts) return null
    const tens = opts.filter((o) => o.shanten === 0 && o.waits && o.waits.length)
    if (!tens.length) return null
    const rows = tens.map((o) => {
      const c = c14.slice()
      c[o.kind]--
      const ws = waitShapes(c.slice(), v.myMeldCount, v.visibleOutside)
      const tanki = ws.length > 0 && ws.every((w) => w.shapes.includes('単騎'))
      const vals = valueWaits(v, kindsOfCounts(c), ws.map((w) => w.kind))
      return { o, ws, tanki, left: ws.reduce((a, w) => a + w.left, 0), value: Math.max(0, ...vals.map((x) => (x.ron ? x.ronPoints : x.tsumoPoints))) }
    })
    const tankiRows = rows.filter((r) => r.tanki)
    if (!tankiRows.length) return null
    // 単騎の選び方を比べる（2種類以上の単騎、または単騎と好形の比較）
    const distinct = new Set(tankiRows.map((r) => r.ws.map((w) => w.kind).join(',')))
    if (distinct.size < 2 && rows.length === tankiRows.length) return null
    const ids = new Set(['MJ-16-004'])
    const lines: CoachLine[] = []
    for (const r of rows.slice(0, 5)) {
      const w = r.ws[0]
      const lab = r.tanki ? chuuLabel(v, w.kind) : { tags: [], easy: false }
      lines.push(calc(`${kindText(r.o.kind)}切り → ${r.tanki ? `${kindText(w.kind)}単騎（残り${w.left}枚）` : `待ち ${kindsText(r.ws.map((x) => x.kind))}（残り${r.left}枚）`}${r.value ? `、ロン${r.value}点` : '、役なし'}${r.o.furiten ? '（フリテン）' : ''}`))
      for (const t of lab.tags) {
        lines.push(heur(`　${kindText(w.kind)}：${t}`))
        if (/1枚切れ|オタ風|スジの1|壁/.test(t)) ids.add('MJ-16-005')
        if (/ドラ|生牌|中張/.test(t)) ids.add('MJ-16-006')
      }
    }
    const cc = countsOf(v.handKinds)
    if (shantenChiitoi(cc.slice().map((n, k) => (k === (opts[0]?.kind ?? -1) ? Math.max(0, n - 1) : n))) === 0) {
      ids.add('MJ-16-007')
      lines.push(heur('七対子のテンパイです。待ちを選ぶときは、リーチ後にその牌が出やすいかどうか（字牌・スジ・壁の周辺）も考えます。'))
    }
    return mk(this, {
      title: '単騎待ちの選び方',
      reason: calc('テンパイになる打牌の中に、単騎待ちがあります。'),
      explain: lines,
      compare: [heur('単騎は、残り枚数と、他家からの出やすさを比べて選びます。出やすい牌でも、他家が持っているとは限りません。')],
      caution: [heur('出やすさは経験則です。待ち枚数が多い好形に変えられる場合は、そちらとも比較します。')],
      highlights: [{ role: 'recommend', where: 'hand', kinds: tankiRows.slice(0, 2).map((r) => r.o.kind) }],
      dedupeKey: `tanki:${tens.map((o) => o.kind).join(',')}`,
      catalogIds: [...ids],
    })
  },
}

export const PUSH_RULES: CoachRule[] = [judgeRule, selectRule, tankiRule]
