// 【03 複合形】
import { shantenDetail } from '../../engine/shanten'
import { isHonor, numOf } from '../../engine/tiles'
import { counts13, counts14, options } from '../analyze'
import { countsOf, decompose, findShapes, kindText, kindsText, type Shape } from '../hand'
import type { CoachMatch, CoachRule } from '../types'
import { calc, heur, mk, optLine, rule } from './common'
import { leftOf } from './efficiency'

/** 受け入れ牌ごとに、形と組み合わさってできる順子・刻子を説明する */
function shapeCompletions(sh: Shape): string[] {
  const set = new Set(sh.kinds)
  return sh.accept.map((a) => {
    const k = a.kind
    const runs: string[] = []
    for (const s of [k - 2, k - 1, k]) {
      if (s < 0 || isHonor(s)) continue
      const r = [s, s + 1, s + 2]
      if (r.some((x) => isHonor(x) || Math.floor(x / 9) !== Math.floor(k / 9))) continue
      if (r.filter((x) => x !== k).every((x) => set.has(x))) runs.push(`${numOf(r[0])}${numOf(r[1])}${numOf(r[2])}`)
    }
    const same = sh.kinds.filter((x) => x === k).length
    const what = runs.length ? `順子 ${[...new Set(runs)].join('・')}` : same >= 2 ? '刻子' : same === 1 ? '対子' : '搭子'
    return `${kindText(k)}（残り${a.left}枚）→ ${what}`
  })
}

const SHAPES: Record<Shape['name'], { id: string; text: string; cat: CoachMatch['category']; imp: number }> = {
  'リャンカン形': { id: 'MJ-03-001', text: '嵌張が2つ重なった形です。内側の2種類のどちらでも順子になり、残る1枚も次のくっつきに使えます。', cat: 'リャンカン形・四連形・中ぶくれ形', imp: 3 },
  '四連形': { id: 'MJ-03-002', text: '4枚の連続形です。面子＋浮き牌として組み替えられ、両端や外側の牌で雀頭・搭子ができます。', cat: 'リャンカン形・四連形・中ぶくれ形', imp: 2 },
  '中ぶくれ形': { id: 'MJ-03-003', text: '順子の真ん中の牌が重なった形です。面子＋浮き牌として、周りの牌を広く受け入れます。', cat: 'リャンカン形・四連形・中ぶくれ形', imp: 2 },
  '両面対子': { id: 'MJ-03-004', text: '両面と対子が重なった形です。両面を完成させる牌で順子、対子の牌で刻子になります。', cat: '複合ターツ・複合形', imp: 2 },
  '亜両面': { id: 'MJ-03-013', text: '嵌張と両面が重なった形（亜両面）です。複数の牌で順子になります。', cat: '多面張・ノベタン・亜両面', imp: 3 },
  '嵌張対子': { id: 'MJ-03-005', text: '嵌張と対子が重なった形です。嵌張の真ん中で順子、対子の牌で刻子になります。', cat: '複合ターツ・複合形', imp: 2 },
  '辺張対子': { id: 'MJ-03-006', text: '辺張と対子が重なった形です。辺張の外側で順子、対子の牌で刻子になります。', cat: '複合ターツ・複合形', imp: 2 },
  '2対子形': { id: 'MJ-03-007', text: '隣り合う2つの対子です。どちらかを雀頭にしながら、順子（さらに一盃口）への変化も見込めます。', cat: '複合ターツ・複合形', imp: 2 },
  '面子＋搭子の複合形': { id: 'MJ-03-008', text: '面子と搭子が重なった5枚の形です。分け方が複数あり、どの分け方が得かは受け入れで比べます。', cat: '複合ターツ・複合形', imp: 2 },
  '5枚連続形': { id: 'MJ-03-009', text: '5枚の連続形です。雀頭が別にあり2面子を作る形なら三面張の受けになります。', cat: '複合ターツ・複合形', imp: 2 },
  '7枚連続形': { id: 'MJ-03-010', text: '7枚の連続形です。雀頭込みなら多面張の受けになり、別の分け方も探す価値があります。', cat: '複合ターツ・複合形', imp: 2 },
  '暗刻の複合形': { id: 'MJ-03-011', text: '暗刻とそばの牌の形です。暗刻の一部を雀頭や搭子に組み替えられます。', cat: '複合ターツ・複合形', imp: 2 },
}

// MJ-03-001〜011 / 013：複合形
const shapeRule: CoachRule = {
  id: 'eff.shape',
  category: '複合ターツ・複合形',
  difficulty: 2,
  importance: 2,
  timings: ['deal', 'discard', 'manual'],
  condition: '13枚の手に独立した複合形があり、実際にシャンテン数を進める牌があるとき（形の前後に同じ色の牌がなく、手全体の計算で受け入れになる）',
  exceptions: '前後に同じ色の牌がつながっていて独立していない形、テンパイの手は対象外',
  cooldown: 3,
  catalogIds: ['MJ-03-001', 'MJ-03-002', 'MJ-03-003', 'MJ-03-004', 'MJ-03-005', 'MJ-03-006', 'MJ-03-007', 'MJ-03-008', 'MJ-03-009', 'MJ-03-010', 'MJ-03-011', 'MJ-03-013'],
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || v.myRiichi) return null
    const shapes = findShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    if (shapes.length === 0) return null
    return shapes.map((sh) => {
      const info = SHAPES[sh.name]
      return mk(this, {
        category: info.cat,
        title: sh.name,
        importance: info.imp,
        reason: calc(`手牌の ${kindsText(sh.kinds)} が${sh.name}です。`),
        explain: [rule(info.text), ...shapeCompletions(sh).map(calc)],
        numbers: [calc(`この形の受け入れ：${sh.accept.length}種${sh.accept.reduce((a, b) => a + b.left, 0)}枚。複合形の受け入れは、重なりを除いた和集合で数えています（手全体のシャンテン数を進める牌だけ）。`)],
        caution: [heur('ほかの搭子が十分にあるときは、複合形の一部を外して手を整理することもあります。')],
        highlights: [{ role: 'shape', where: 'hand', kinds: sh.kinds }],
        dedupeKey: `eff.shape:${sh.name}:${sh.kinds.join(',')}`,
        catalogIds: [...new Set([info.id, 'MJ-03-013'])],
      })
    })
  },
}

// MJ-03-012：完成面子を崩す打牌
const breakRule: CoachRule = {
  id: 'eff.breakMentsu',
  category: '複合ターツ・複合形',
  difficulty: 3,
  importance: 2,
  timings: ['draw', 'manual'],
  condition: '受け入れ最多の打牌が、どの分け方でも完成面子の一部を崩す牌のとき',
  exceptions: 'リーチ中は出さない',
  cooldown: 4,
  catalogIds: ['MJ-03-012'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length < 2) return null
    const best = opts[0]
    if (best.acceptTotal <= opts[1].acceptTotal) return null
    const ds = decompose(c.slice(), v.myMeldCount)
    if (ds.length === 0) return null
    const inMentsu = ds.every((d) => d.blocks.some((b) => (b.type === 'shuntsu' || b.type === 'koutsu') && b.kinds.includes(best.kind)))
    if (!inMentsu) return null
    return mk(this, {
      title: '完成面子を崩す選択',
      reason: calc(`受け入れ最多の ${kindText(best.kind)} 切りは、完成している面子の一部を切る打牌です。`),
      explain: [calc(optLine(best)), calc(`2番目：${optLine(opts[1])}`), heur('完成面子でも、崩して形を組み替えたほうが受け入れが広くなることがあります。')],
      highlights: [{ role: 'recommend', where: 'hand', kinds: [best.kind] }],
      dedupeKey: `eff.breakMentsu:${best.kind}`,
      catalogIds: ['MJ-03-012'],
    })
  },
}

// MJ-03-014 / 015 / MJ-05-008：七対子との比較
const chiitoiRule: CoachRule = {
  id: 'eff.chiitoi',
  category: '七対子・対々和',
  difficulty: 2,
  importance: 2,
  timings: ['draw', 'manual'],
  condition: '門前で対子が3組以上あり、七対子のシャンテン数が通常の形と近い（差1以内）とき',
  exceptions: '副露している手は対象外（七対子は門前のみ）',
  cooldown: 4,
  catalogIds: ['MJ-03-014', 'MJ-03-015', 'MJ-05-008'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.myMeldCount > 0) return null
    const c = counts14(ctx) ?? countsOf(v.handKinds)
    const pairs = c.filter((n) => n >= 2).length
    if (pairs < 3) return null
    const det = shantenDetail(c.slice(), 0)
    if (det.chiitoi - det.normal > 1) return null
    const ids = ['MJ-03-014']
    const explain = [calc(`対子が${pairs}組あります。通常の形 ${det.normal}シャンテン、七対子 ${det.chiitoi}シャンテン。`)]
    if (Math.abs(det.chiitoi - det.normal) <= 1) {
      ids.push('MJ-03-015')
      explain.push(heur('両方のシャンテン数が近いので、どちらにも進める打牌（両天秤）を考えます。'))
    }
    const hand13 = counts13(ctx)
    if (det.chiitoi === 1 || (hand13 && shantenDetail(hand13.slice(), 0).chiitoi === 1)) {
      ids.push('MJ-05-008')
      const singles = c.map((n, k) => ({ n, k })).filter((x) => x.n === 1).map((x) => x.k)
      explain.push(calc(`七対子の一向聴。単騎の候補：${singles.map((k) => `${kindText(k)}（残り${leftOf(k, c, v.visibleOutside)}枚）`).join('・')}`))
      explain.push(heur('七対子の待ちは、残り枚数に加えて、他家から出やすい牌（字牌・端牌・場に1枚切れの牌など）を選ぶのが基本です。'))
    }
    return mk(this, {
      title: '七対子も視野に',
      reason: calc(`対子が${pairs}組あり、七対子が通常の形と同じくらい近い手です。`),
      explain,
      caution: [rule('七対子は7種類の対子が必要で、同じ牌4枚を2対子としては数えません。'), heur('七対子は25符・2翻で、ドラが対子になると打点が上がりやすい形です。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: c.map((n, k) => (n >= 2 ? k : -1)).filter((k) => k >= 0) }],
      dedupeKey: `eff.chiitoi:${det.normal}:${det.chiitoi}:${pairs}`,
      catalogIds: ids,
    })
  },
}

export const SHAPE_RULES: CoachRule[] = [shapeRule, breakRule, chiitoiRule]
