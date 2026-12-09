// 【08 鳴き・カン】【07-006〜008 対々和】（鳴き・カンの確認が出たとき）
import { shanten } from '../../engine/shanten'
import { isDragon, isHonor, isSimple, numOf, suitOf, type Kind } from '../../engine/tiles'
import { myDiscardKinds } from '../analyze'
import { countsOf, discardOptions, kindText, kindsText } from '../hand'
import type { CoachLine, CoachRule } from '../types'
import type { CoachView } from '../view'
import { calc, heur, mk, rule, shText } from './common'

const NAMES = ['あなた', '下家', '対面', '上家']
const isYakuhai = (v: CoachView, k: Kind) => isDragon(k) || k === 27 + v.roundWind || k === 27 + v.seatWind

/** 鳴いたあとに「確実に」残る役の候補（ルールで判定できるものだけ） */
function sureYaku(v: CoachView, hand: number[], meldKinds: Kind[][]): string[] {
  const out: string[] = []
  const all = [...hand.flatMap((n, k) => Array(n).fill(k) as Kind[]), ...meldKinds.flat()]
  if (meldKinds.some((m) => m[0] === m[1] && isYakuhai(v, m[0]))) out.push('役牌（鳴いた刻子）')
  else if (hand.some((n, k) => n >= 3 && isYakuhai(v, k))) out.push('役牌（手の中の暗刻）')
  if (v.rules.kuitan && all.every(isSimple)) out.push('タンヤオ（今は全部が中張牌）')
  const suits = new Set(all.filter((k) => !isHonor(k)).map(suitOf))
  if (suits.size === 1 && all.some(isHonor)) out.push('混一色（1色＋字牌だけ）')
  if (suits.size === 1 && !all.some(isHonor)) out.push('清一色（1色だけ）')
  return out
}

interface CallSim {
  label: string
  used: Kind[]
  meld: Kind[]
  shantenAfter: number
  acceptAfter: number
  discard: Kind
  type: 'pon' | 'chi' | 'minkan'
}

const callRule: CoachRule = {
  id: 'call.chance',
  category: '鳴き判断',
  difficulty: 2,
  importance: 3,
  timings: ['callChance', 'manual'],
  condition: 'ポン・チー・カンの確認が出たとき、鳴く場合と鳴かない場合を比べる',
  exceptions: 'ロンの確認は対象外（和了のルールで扱う）。鳴くかどうかの最適解は断定しない',
  cooldown: 0,
  catalogIds: ['MJ-08-001', 'MJ-08-002', 'MJ-08-003', 'MJ-08-004', 'MJ-08-005', 'MJ-08-006', 'MJ-08-007', 'MJ-08-008', 'MJ-08-009', 'MJ-08-010', 'MJ-07-006', 'MJ-07-007', 'MJ-07-008'],
  detect(ctx) {
    const v = ctx.view
    const ch = v.callChance
    if (!ch || (!ch.pon.length && !ch.chi.length && !ch.minkan)) return null
    const c13 = countsOf(v.handKinds)
    const sh0 = shanten(c13.slice(), v.myMeldCount)
    const own = myDiscardKinds(ctx)
    // 鳴かない場合の受け入れ
    let accept0 = 0
    for (let k = 0; k < 34; k++) {
      if (c13[k] >= 4) continue
      c13[k]++
      if (shanten(c13, v.myMeldCount) < sh0) accept0 += Math.max(0, 4 - (c13[k] - 1) - v.visibleOutside[k])
      c13[k]--
    }
    const sims: CallSim[] = []
    const sim = (type: CallSim['type'], used: Kind[], label: string) => {
      const c = c13.slice()
      for (const k of used) c[k]--
      const opts = discardOptions(c, v.myMeldCount + 1, v.visibleOutside, own, v.doraKinds)
      if (type === 'minkan') {
        // 大明槓は嶺上牌を引くので、その時点では手が1枚減る
        sims.push({ type, used, meld: [...used, ch.kind], label, shantenAfter: shanten(c.slice(), v.myMeldCount + 1), acceptAfter: 0, discard: -1 })
        return
      }
      const best = opts[0]
      if (best) sims.push({ type, used, meld: [...used, ch.kind].sort((a, b) => a - b), label, shantenAfter: best.shanten, acceptAfter: best.acceptTotal, discard: best.kind })
    }
    for (const p of ch.pon.slice(0, 1)) sim('pon', p, 'ポン')
    for (const p of ch.chi) sim('chi', p, `チー（${kindsText([...p, ch.kind])}）`)
    if (ch.minkan) sim('minkan', [ch.kind, ch.kind, ch.kind], '大明槓')
    if (!sims.length) return null
    const ids = new Set<string>(['MJ-08-001'])
    const lines: CoachLine[] = [calc(`鳴かない：今 ${shText(sh0)}、受け入れ${accept0}枚`)]
    for (const s of sims) lines.push(calc(s.type === 'minkan' ? `${s.label}：嶺上牌を引いて ${shText(s.shantenAfter)}（新しいドラが1枚めくられる）` : `${s.label}：${kindText(s.discard)}を切って ${shText(s.shantenAfter)}、受け入れ${s.acceptAfter}枚`))
    const caution: CoachLine[] = []
    const why: CoachLine[] = []
    const main = sims[0]
    // 役の確認
    const meldsAfter = [...v.myMelds.map((m) => m.kinds), main.meld]
    const handAfter = c13.slice()
    for (const k of main.used) handAfter[k]--
    const yaku = sureYaku(v, handAfter, meldsAfter)
    if (yaku.length) lines.push(rule(`鳴いても残る役：${yaku.join('・')}`))
    else {
      ids.add('MJ-08-002')
      caution.push(rule(`鳴いたあとに確定している役がありません。役がないと和了れません（${v.rules.atozuke ? 'このルールでは後から役をつける「後付け」ができます' : 'このルールでは後付けができません'}）。`))
    }
    const doraN = v.handKinds.filter((k) => v.doraKinds.includes(k)).length + v.myAka
    if (doraN >= 2 && yaku.some((y) => /役牌|タンヤオ/.test(y))) {
      ids.add('MJ-08-003')
      why.push(heur(`ドラが${doraN}枚あり、${yaku[0]}で和了れる形です。鳴いて速度を上げる価値が高い場面です。`))
    }
    if (v.dealerSeat !== 0 && doraN === 0) {
      ids.add('MJ-08-004')
      why.push(heur(`${NAMES[v.dealerSeat]}が親です。安い和了でも親を流す・順位を守る価値があります。`))
    }
    for (const s of sims.filter((x) => x.type === 'chi')) {
      const [a, b] = [...s.used].sort((x, y) => x - y)
      const kind = b - a === 2 ? '嵌張' : (numOf(a) === 1 && ch.kind === a + 2) || (numOf(b) === 9 && ch.kind === b - 2) ? '辺張' : '両面'
      ids.add('MJ-08-005')
      lines.push(rule(`${s.label} は手の${kind} ${kindsText([a, b])} を使う鳴きです。${kind === '両面' ? '両面は門前でも埋まりやすいので、鳴く価値は愚形より低めです。' : '愚形を鳴いて解消する形です。'}`))
      break
    }
    if (ch.pon.length && c13[ch.kind] === 2 && c13.filter((n) => n >= 2).length === 1) {
      ids.add('MJ-08-006')
      caution.push(rule(`${kindText(ch.kind)}は今の唯一の対子（雀頭候補）です。ポンすると雀頭を別に作る必要があります。`))
    }
    if (main.shantenAfter >= sh0) {
      ids.add('MJ-08-007')
      caution.push(calc(`${main.label}してもシャンテン数が進みません（${shText(sh0)} → ${shText(main.shantenAfter)}）。役・形・守備が良くなるかで判断します。`))
    }
    if (v.closed) {
      ids.add('MJ-08-008')
      caution.push(rule('鳴くと門前でなくなり、リーチ・裏ドラ・門前ツモ（・平和・一盃口など門前限定の役）がつかなくなります。'))
    }
    const riichiOthers = v.players.filter((p) => p.seat !== 0 && p.riichi).length
    if (riichiOthers || v.myMeldCount + 1 >= 3) {
      ids.add('MJ-08-009')
      caution.push(heur(riichiOthers ? '他家がリーチしています。安い手で鳴くと手牌が減り、安全牌が足りなくなりやすいです。' : '3つ目の副露になります。手牌が4枚になり、守りの選択肢がかなり減ります。'))
    }
    if (ch.minkan) {
      ids.add('MJ-08-010')
      caution.push(rule('大明槓をすると新しいドラが1枚めくられ（自分にも他家にも乗る可能性）、嶺上牌を1枚引きます。'))
    }
    if (ch.pon.length) {
      const pairs = c13.filter((n) => n >= 2).length
      if (pairs >= 3) {
        ids.add('MJ-07-006')
        why.push(heur(`対子が${pairs}組あります。対子が多いだけで対々和に決めず、通常の手・七対子と速さ・打点を比べます。`))
      }
      if (v.myMeldCount >= 1) {
        ids.add('MJ-07-007')
        caution.push(heur('副露が増えるほど手牌が減り、守備の選択肢が少なくなります。'))
      }
      if (isHonor(ch.kind)) {
        ids.add('MJ-07-008')
        lines.push(calc(`${kindText(ch.kind)}は残り${Math.max(0, 4 - c13[ch.kind] - v.visibleOutside[ch.kind])}枚。字牌の対子は、場に見えている枚数で今後出てくるかどうかが変わります。`))
      }
    }
    return mk(this, {
      title: `${NAMES[ch.from]}の ${kindText(ch.kind)} を鳴くか`,
      reason: calc(`${sims.map((s) => s.label).join('・')}ができます。`),
      explain: lines,
      why,
      caution,
      highlights: [{ role: 'shape', where: 'hand', kinds: main.used }],
      dedupeKey: `call:${v.roundNo}:${ch.tile}`,
      catalogIds: [...ids],
    })
  },
}

// MJ-08-010〜012：自分の手番のカン（暗槓・加槓）
const kanRule: CoachRule = {
  id: 'call.kan',
  category: '鳴き判断',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '自分の手番で暗槓・加槓ができるとき',
  exceptions: 'なし',
  cooldown: 0,
  catalogIds: ['MJ-08-010', 'MJ-08-011', 'MJ-08-012'],
  detect(ctx) {
    const v = ctx.view
    const o = v.turnOpts
    if (!o || (!o.ankan.length && !o.kakan.length)) return null
    const ids = ['MJ-08-010']
    const lines: CoachLine[] = [rule('カンをすると新しいドラが1枚めくられ、嶺上牌を1枚引きます。新しいドラは他家の手にも乗る可能性があります。')]
    if (o.ankan.length) lines.push(rule(`暗槓できる牌：${o.ankan.map(kindText).join('・')}（門前のまま。暗槓は副露に数えないのでリーチもできます）`))
    if (o.kakan.length) {
      ids.push('MJ-08-011')
      lines.push(rule(`加槓できる牌：${o.kakan.map(kindText).join('・')}。加槓した牌で他家が和了れると「槍槓」でロンされます。`))
    }
    if (v.myRiichi && o.ankan.length) {
      ids.push('MJ-08-012')
      lines.push(rule('リーチ後の暗槓は、待ちが変わらないときだけできます。このボタンが出ているのは、対局エンジンが待ちが変わらないことを確認したからです。'))
    }
    return mk(this, {
      title: 'カンするか',
      reason: rule(`${[...o.ankan, ...o.kakan].map(kindText).join('・')} でカンができます。`),
      explain: lines,
      caution: [heur('他家がリーチしているときのカンは、相手のドラを増やすことにもなります。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: [...o.ankan, ...o.kakan] }],
      dedupeKey: `kan:${v.roundNo}:${[...o.ankan, ...o.kakan].join(',')}`,
      catalogIds: ids,
    })
  },
}

export const CALL_RULES: CoachRule[] = [callRule, kanRule]
