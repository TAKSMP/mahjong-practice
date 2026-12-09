// 第1段階：牌効率・複合形・シャンテン数・受け入れ枚数
// 文章の basis: calc = 計算結果 / rule = ルールで確定 / heuristic = 経験則（断定しない）

import { shantenDetail } from '../../engine/shanten'
import { isHonor, kindOf, numOf } from '../../engine/tiles'
import { clearLoss, closeToBest, counts13, counts14, decomp13, myDiscardKinds, options } from '../analyze'
import { decompose, findShapes, isolatedKinds, isolatedPotential, kindText, kindsText, waitName, waitShapes, type Accept, type DiscardOption, type Shape } from '../hand'
import type { CoachLine, CoachMatch, CoachRule } from '../types'

const calc = (text: string): CoachLine => ({ text, basis: 'calc' })
const rule = (text: string): CoachLine => ({ text, basis: 'rule' })
const heur = (text: string): CoachLine => ({ text, basis: 'heuristic' })

const shText = (n: number) => (n <= -1 ? '和了' : n === 0 ? 'テンパイ' : `${n}シャンテン`)
const acceptText = (a: Accept[]) => a.map((x) => `${kindText(x.kind)}${x.left}枚`).join('・')
const optLine = (o: DiscardOption) =>
  `${kindText(o.kind)}切り：${shText(o.shanten)}、受け入れ${o.accept.length}種${o.acceptTotal}枚${o.goodShapeTotal !== null ? `（良形テンパイになる牌${o.goodShapeTotal}枚）` : ''}${o.waits ? `、待ち ${acceptText(o.waits)}${o.furiten ? '（フリテン）' : ''}` : ''}`

/** 最善と同じくらいの打牌（複数ある） */
function bestGroup(opts: DiscardOption[]): DiscardOption[] {
  const best = opts[0]
  return opts.filter((o) => o.shanten === best.shanten && o.acceptTotal === best.acceptTotal)
}

// ---------- 牌効率：今のシャンテン数と何切る ----------
const shantenRule: CoachRule = {
  id: 'eff.shanten',
  category: '牌効率',
  difficulty: 1,
  importance: 1,
  timings: ['draw', 'manual'],
  condition: '自分の手番（14枚）で、シャンテン数と打牌候補を計算する',
  exceptions: 'リーチ後（ツモ切りのみ）は出さない',
  cooldown: 0,
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const opts = options(ctx)
    const c = counts14(ctx)
    if (!opts || !c || opts.length === 0) return null
    const best = bestGroup(opts)
    const det = shantenDetail(c.slice(), v.myMeldCount)
    const explain: CoachLine[] = [calc(`今の手（14枚）：通常の形 ${det.normal <= -1 ? '和了' : `${det.normal}シャンテン`}${v.myMeldCount === 0 ? `、七対子 ${det.chiitoi}シャンテン、国士無双 ${det.kokushi}シャンテン` : ''}`)]
    if (v.myMeldCount === 0 && det.chiitoi < det.normal) explain.push(calc('七対子のほうがシャンテン数が少ない手です。対子の多さを意識しましょう。'))
    if (v.myMeldCount === 0 && det.kokushi < det.normal && det.kokushi <= 3) explain.push(calc('国士無双のほうがシャンテン数が少ない手です。'))
    return {
      ruleId: this.id,
      category: this.category,
      title: '牌効率：何を切るか',
      importance: this.importance,
      reason: calc(`切ったあと${shText(opts[0].shanten)}になる打牌が最も進みます。`),
      explain,
      recommend: calc(`推奨：${best.map((o) => kindText(o.kind)).join(' / ')} 切り（受け入れ${best[0].acceptTotal}枚）`),
      why: [calc('シャンテン数を最も小さく保ち、その中で受け入れ枚数（有効牌の残り枚数）が最も多い打牌です。')],
      compare: opts.slice(0, 4).map((o) => calc(optLine(o))),
      caution: [heur('打点（ドラ・役）や守備を優先して、あえて受け入れの少ない打牌を選ぶこともあります。')],
      highlights: [{ role: 'recommend', where: 'hand', kinds: best.map((o) => o.kind) }],
      assess: 'info',
      dedupeKey: `eff.shanten:${opts[0].shanten}:${best.map((o) => o.kind).join(',')}`,
    }
  },
}

// ---------- 受け入れ枚数：選んだ・切った牌の比較 ----------
const acceptRule: CoachRule = {
  id: 'eff.accept',
  category: '受け入れ枚数',
  difficulty: 1,
  importance: 4,
  timings: ['select', 'discard'],
  condition: '選んだ（切った）牌の受け入れ枚数が、最も多い打牌より少ないとき',
  exceptions: 'リーチ中・他家のリーチに対する守備・ドラを残す打牌は誤答にしない',
  cooldown: 0,
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || ctx.tile === undefined) return null
    const opts = options(ctx)
    if (!opts || opts.length === 0) return null
    const k = kindOf(ctx.tile)
    const chosen = opts.find((o) => o.kind === k)
    if (!chosen) return null
    const best = opts[0]
    const group = bestGroup(opts)
    const ok = closeToBest(chosen, best)
    const riichiOther = v.players.some((p, i) => i !== 0 && p.riichi)
    const keepsDora = best.isDora
    let assess: CoachMatch['assess'] = ok ? 'good' : clearLoss(chosen, best) ? 'mistake' : 'acceptable'
    if (assess === 'mistake' && (riichiOther || keepsDora)) assess = 'acceptable'
    const selecting = ctx.timing === 'select'
    if (ok) {
      // 良い打牌：記録だけ（ポップアップは出さない）
      return {
        ruleId: this.id,
        category: this.category,
        title: '受け入れ枚数',
        importance: 0,
        reason: calc(`${kindText(k)}切りは受け入れ${chosen.acceptTotal}枚で、最多（${best.acceptTotal}枚）とほぼ同じです。`),
        explain: [calc(optLine(chosen))],
        highlights: [],
        assess: selecting ? 'info' : 'good',
        dedupeKey: `eff.accept:ok:${k}`,
      }
    }
    const shBack = chosen.shanten > best.shanten
    const explain: CoachLine[] = [calc(optLine(chosen)), calc(`最善：${optLine(best)}`)]
    if (shBack) explain.unshift(calc(`${kindText(k)}を切ると${shText(chosen.shanten)}に戻ります（シャンテン戻し）。`))
    const caution: CoachLine[] = []
    if (riichiOther) caution.push(heur('他家がリーチしています。安全を優先して受け入れを落とすのは、よくある判断です。'))
    if (best.isDora) caution.push(heur(`最善の ${kindText(best.kind)} はドラです。打点のために残す判断もあります。`))
    caution.push(heur('受け入れの数だけでなく、良形になりやすさ・打点・安全度でも打牌は変わります。'))
    return {
      ruleId: this.id,
      category: this.category,
      title: shBack ? 'シャンテン戻しに注意' : '受け入れ枚数のロス',
      importance: shBack ? 5 : clearLoss(chosen, best) ? 4 : 3,
      reason: calc(`${selecting ? '選んだ' : '切った'} ${kindText(k)} は、受け入れ${chosen.acceptTotal}枚。最多の打牌は${best.acceptTotal}枚です（差 ${best.acceptTotal - chosen.acceptTotal}枚）。`),
      explain,
      recommend: calc(`受け入れ最多：${group.map((o) => kindText(o.kind)).join(' / ')} 切り`),
      why: [calc(`有効牌：${acceptText(best.accept)}`)],
      compare: opts.slice(0, 3).map((o) => calc(optLine(o))),
      numbers: [calc(`受け入れ枚数は、自分の手牌と場に見えている牌を除いて数えています。`)],
      caution,
      highlights: [
        { role: 'recommend', where: 'hand', kinds: group.map((o) => o.kind) },
      ],
      assess: selecting ? 'info' : assess,
      dedupeKey: `eff.accept:${k}:${best.kind}:${v.turn}`,
    }
  },
}

// ---------- 5ブロック理論 ----------
const fiveBlockRule: CoachRule = {
  id: 'eff.fiveblock',
  category: '5ブロック理論',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '一向聴以前・序盤で、浮き牌がなく面子と搭子（対子を含む）が6つ以上ある（搭子を外す局面）、または4つ以下で浮き牌があるとき',
  exceptions: '七対子・国士に向かう手、リーチ中は出さない',
  cooldown: 3,
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.turn > 10) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.normal < 1 || det.chiitoi < det.normal) return null
    const d = decompose(c.slice(), v.myMeldCount)[0]
    if (!d) return null
    const pairs = d.blocks.filter((b) => b.type === 'pair').length
    const taatsuBlocks = d.blocks.filter((b) => b.type === 'ryanmen' || b.type === 'kanchan' || b.type === 'penchan')
    const blocks = d.mentsu + taatsuBlocks.length + pairs
    const best = opts[0]
    if (blocks >= 6) {
      // 浮き牌があるなら、まず浮き牌から切るのが先（ブロックを外す局面ではない）
      if (isolatedKinds(c).length > 0) return null
      // 弱い搭子（辺張・嵌張）を崩す打牌が、最善と同じくらいなら推奨
      const weak = taatsuBlocks.filter((b) => b.type !== 'ryanmen')
      const cand = opts.filter((o) => closeToBest(o, best) && weak.some((b) => b.kinds.includes(o.kind)))
      if (cand.length === 0) return null
      return {
        ruleId: this.id,
        category: this.category,
        title: '5ブロック理論：ブロックが多すぎる',
        importance: this.importance,
        reason: calc(`面子${d.mentsu}・搭子${taatsuBlocks.length}・対子${pairs}で、ブロックが${blocks}つあります。和了の形は4面子1雀頭＝5ブロックです。`),
        explain: [
          heur('ブロックが6つ以上あるときは、弱い搭子（辺張・嵌張）を1つ外して、残りのブロックを強くするのが基本です。'),
          calc(`弱い搭子：${weak.map((b) => kindsText(b.kinds)).join('、')}`),
        ],
        recommend: calc(`推奨：${cand.map((o) => kindText(o.kind)).join(' / ')} 切り（搭子を外す）`),
        why: [calc(`${optLine(cand[0])}。最多の受け入れ（${best.acceptTotal}枚）とほぼ同じです。`)],
        caution: [heur('ドラや役に絡む搭子は残す、浮き牌を残して手を広げる、などの例外があります。')],
        highlights: [
          { role: 'shape', where: 'hand', kinds: weak.flatMap((b) => b.kinds) },
          { role: 'recommend', where: 'hand', kinds: cand.map((o) => o.kind) },
        ],
        assess: 'info',
        dedupeKey: `eff.fiveblock:over:${blocks}`,
      }
    }
    if (blocks <= 4) {
      const iso = isolatedKinds(c)
      if (iso.length === 0) return null
      return {
        ruleId: this.id,
        category: this.category,
        title: '5ブロック理論：ブロックが足りない',
        importance: 2,
        reason: calc(`面子と搭子（対子を含む）が${blocks}つで、5ブロックに足りません。`),
        explain: [heur('ブロックが足りないうちは、浮き牌（孤立牌）を残し、くっついて搭子になるのを待ちます。外すのは、くっつきにくい孤立牌からが基本です。')],
        recommend: calc(`受け入れ最多：${bestGroup(opts).map((o) => kindText(o.kind)).join(' / ')} 切り`),
        compare: opts.slice(0, 3).map((o) => calc(optLine(o))),
        caution: [heur('字牌の役牌やドラは、くっつきにくくても残す価値があります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: bestGroup(opts).map((o) => o.kind) }],
        assess: 'info',
        dedupeKey: `eff.fiveblock:under:${blocks}`,
      }
    }
    return null
  },
}

// ---------- 孤立牌の価値 ----------
const isolatedRule: CoachRule = {
  id: 'eff.isolated',
  category: '孤立牌の価値',
  difficulty: 1,
  importance: 2,
  timings: ['select', 'discard', 'manual'],
  condition: '2シャンテン以上で孤立牌を切るとき、くっつきやすさで比べる',
  exceptions: 'ドラ・役牌・安全牌として残す場合は例外',
  cooldown: 2,
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    if (opts[0].shanten < 2) return null
    const iso = isolatedKinds(c)
    if (iso.length < 2) return null
    const pot = iso
      .map((k) => ({ k, ...isolatedPotential(k, c, v.visibleOutside), dora: v.doraKinds.includes(k) }))
      .sort((a, b) => a.total - b.total)
    const lines = pot.map((p) => calc(`${kindText(p.k)}：くっつく牌 ${kindsText(p.kinds)}（残り${p.total}枚）${p.dora ? ' ★ドラ' : ''}`))
    const lowest = pot.filter((p) => !p.dora)[0]
    if (!lowest) return null
    if (ctx.tile !== undefined) {
      const k = kindOf(ctx.tile)
      const mine = pot.find((p) => p.k === k)
      if (!mine) return null
      // くっつきやすさが明らかに上の孤立牌を先に切ったとき
      if (mine.total - lowest.total < 4 || mine.dora) return null
      const optMine = opts.find((o) => o.kind === k)!
      const optLow = opts.find((o) => o.kind === lowest.k)!
      if (!closeToBest(optLow, opts[0])) return null
      return {
        ruleId: this.id,
        category: this.category,
        title: '孤立牌の価値',
        importance: this.importance,
        reason: calc(`${kindText(k)}（くっつく牌${mine.total}枚）より、${kindText(lowest.k)}（${lowest.total}枚）のほうが搭子になりにくい孤立牌です。`),
        explain: [heur('孤立牌は、真ん中の数牌（3〜7）ほど搭子になりやすく価値が高く、字牌や1・9は低いのが基本です。'), ...lines],
        recommend: calc(`くっつきにくい ${kindText(lowest.k)} から切るのが基本です。`),
        compare: [calc(optLine(optMine)), calc(optLine(optLow))],
        caution: [heur('役牌（重なれば役）・ドラ・他家への安全牌として、字牌を残す判断もあります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: [lowest.k] }],
        assess: ctx.timing === 'discard' ? 'acceptable' : 'info',
        dedupeKey: `eff.isolated:${k}:${lowest.k}`,
      }
    }
    return {
      ruleId: this.id,
      category: this.category,
      title: '孤立牌の価値',
      importance: 1,
      reason: calc(`孤立牌が${iso.length}枚あります。`),
      explain: [heur('孤立牌は、真ん中の数牌（3〜7）ほど搭子になりやすく価値が高く、字牌や1・9は低いのが基本です。'), ...lines],
      recommend: calc(`くっつきにくい順：${pot.map((p) => kindText(p.k)).join(' → ')}`),
      highlights: [{ role: 'recommend', where: 'hand', kinds: [lowest.k] }],
      assess: 'info',
      dedupeKey: `eff.isolated:list:${iso.join(',')}`,
    }
  },
}

// ---------- 複合形 ----------
/** 受け入れ牌ごとに、形と組み合わさってできる順子・刻子を説明する */
function shapeCompletions(sh: Shape): string[] {
  const set = new Set(sh.kinds)
  return sh.accept.map((a) => {
    const k = a.kind
    const runs: string[] = []
    for (const s of [k - 2, k - 1, k]) {
      if (isHonor(s) || s < 0) continue
      const r = [s, s + 1, s + 2]
      if (r.some((x) => isHonor(x) || Math.floor(x / 9) !== Math.floor(k / 9))) continue
      if (r.filter((x) => x !== k).every((x) => set.has(x))) runs.push(`${numOf(r[0])}${numOf(r[1])}${numOf(r[2])}`)
    }
    const pair = sh.kinds.filter((x) => x === k).length
    const what = runs.length ? `順子 ${[...new Set(runs)].join('・')}` : pair >= 2 ? '刻子' : pair === 1 ? '対子' : '搭子'
    return `${kindText(k)}（残り${a.left}枚）→ ${what}`
  })
}

const SHAPE_TEXT: Record<Shape['name'], string> = {
  'リャンカン形': '嵌張が2つ重なった形です。2か所のどちらを引いても順子になり、嵌張1つより受け入れが倍になります。',
  '中ぶくれ形': '順子の真ん中の牌が重なった形です。順子＋1枚として、周りの牌を広く受け入れます。',
  '四連形': '4枚の連続形です。順子＋1枚として、両端や外側の牌で搭子・雀頭ができます。',
  '亜両面': '嵌張と両面が重なった形です。2種類の牌で順子になります。',
  '両面対子': '対子と両面が重なった形です。両面の外側で順子、対子の牌で刻子になります。',
  '嵌張対子': '対子と嵌張が重なった形です。嵌張の真ん中で順子、対子の牌で刻子になります。',
  '辺張対子': '対子と辺張が重なった形です。辺張の外側で順子、対子の牌で刻子になります。',
}
const SHAPE_CATEGORY: Record<Shape['name'], CoachMatch['category']> = {
  'リャンカン形': 'リャンカン形・四連形・中ぶくれ形',
  '中ぶくれ形': 'リャンカン形・四連形・中ぶくれ形',
  '四連形': 'リャンカン形・四連形・中ぶくれ形',
  '亜両面': '多面張・ノベタン・亜両面',
  '両面対子': '複合ターツ・複合形',
  '嵌張対子': '複合ターツ・複合形',
  '辺張対子': '複合ターツ・複合形',
}

const shapeRule: CoachRule = {
  id: 'eff.shape',
  category: '複合ターツ・複合形',
  difficulty: 2,
  importance: 2,
  timings: ['deal', 'discard', 'manual'],
  condition: '13枚の手に、独立した複合形（リャンカン・中ぶくれ・四連・亜両面・対子との複合）があり、実際にシャンテン数を進める牌があるとき',
  exceptions: '前後に同じ色の牌がつながっていて独立していない形、テンパイの手は対象外',
  cooldown: 3,
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || v.myRiichi) return null
    const shapes = findShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    if (shapes.length === 0) return null
    return shapes.map((sh) => ({
      ruleId: this.id,
      category: SHAPE_CATEGORY[sh.name],
      title: sh.name,
      importance: sh.name === 'リャンカン形' || sh.name === '亜両面' ? 3 : 2,
      reason: calc(`手牌の ${kindsText(sh.kinds)} が${sh.name}です。`),
      explain: [rule(SHAPE_TEXT[sh.name]), ...shapeCompletions(sh).map(calc)],
      numbers: [calc(`この形の受け入れ：${sh.accept.length}種${sh.accept.reduce((a, b) => a + b.left, 0)}枚（手全体のシャンテン数を進める牌だけ数えています）`)],
      caution: [heur('ほかの搭子が十分にあるときは、複合形の一部を外して手を整理することもあります。')],
      highlights: [
        { role: 'shape', where: 'hand', kinds: sh.kinds },
      ],
      assess: 'info',
      dedupeKey: `eff.shape:${sh.name}:${sh.kinds.join(',')}`,
    }))
  },
}

// ---------- ターツ選択 ----------
const taatsuRule: CoachRule = {
  id: 'eff.taatsu',
  category: 'ターツ選択',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '搭子を1つ外す局面（ブロック6つ以上）で、外す搭子の候補が2つ以上あるとき',
  exceptions: '七対子狙い・リーチ中は対象外',
  cooldown: 3,
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0 || opts[0].shanten < 1) return null
    const d = decompose(c.slice(), v.myMeldCount)[0]
    if (!d) return null
    const taatsu = d.blocks.filter((b) => b.type === 'ryanmen' || b.type === 'kanchan' || b.type === 'penchan')
    const pairs = d.blocks.filter((b) => b.type === 'pair').length
    if (d.mentsu + taatsu.length + pairs < 6 || taatsu.length < 2) return null
    const NAME = { ryanmen: '両面', kanchan: '嵌張', penchan: '辺張' } as Record<string, string>
    const rows = taatsu
      .map((b) => {
        const best = opts.filter((o) => b.kinds.includes(o.kind)).sort((x, y) => y.acceptTotal - x.acceptTotal)[0]
        return { b, best }
      })
      .filter((r) => r.best)
    if (rows.length < 2) return null
    rows.sort((x, y) => y.best.acceptTotal - x.best.acceptTotal)
    const pick = rows[0]
    return {
      ruleId: this.id,
      category: this.category,
      title: 'ターツ選択',
      importance: this.importance,
      reason: calc(`搭子が${taatsu.length}つあり、どれか1つを外す局面です。`),
      explain: rows.map((r) => calc(`${NAME[r.b.type]} ${kindsText(r.b.kinds)} を外す（${kindText(r.best.kind)}切り）→ 受け入れ${r.best.acceptTotal}枚`)),
      recommend: calc(`推奨：${NAME[pick.b.type]} ${kindsText(pick.b.kinds)} を外す（${kindText(pick.best.kind)}切り）`),
      why: [heur('一般に、両面＞嵌張≧辺張の順に強い搭子です。嵌張は周りの牌で両面に変わることがあり、辺張より少し有利になりやすいです。'), calc('ここでは実際の受け入れ枚数で比べています。')],
      caution: [heur('ドラや役（タンヤオ・一気通貫など）に絡む搭子は、受け入れが少なくても残すことがあります。')],
      highlights: [
        { role: 'shape', where: 'hand', kinds: taatsu.flatMap((b) => b.kinds) },
        { role: 'recommend', where: 'hand', kinds: [pick.best.kind] },
      ],
      assess: 'info',
      dedupeKey: `eff.taatsu:${rows.map((r) => r.b.kinds.join('-')).join('|')}`,
    }
  },
}

// ---------- 一向聴の形 ----------
const iishantenRule: CoachRule = {
  id: 'eff.iishanten',
  category: '一向聴の形',
  difficulty: 2,
  importance: 3,
  timings: ['discard', 'manual'],
  condition: '打牌後の13枚が一向聴（通常の形）のとき、形の種類と受け入れを示す',
  exceptions: '七対子・国士の一向聴は通常形の分類をしない',
  cooldown: 4,
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || v.myRiichi) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.normal !== 1 || det.best !== 1) return null
    const ds = decomp13(ctx) ?? []
    if (ds.length === 0) return null
    // 一番わかりやすい分け方：面子が多い順
    const d = [...ds].sort((a, b) => b.mentsu - a.mentsu)[0]
    const taatsu = d.blocks.filter((b) => b.type === 'ryanmen' || b.type === 'kanchan' || b.type === 'penchan')
    const pairs = d.blocks.filter((b) => b.type === 'pair')
    let name = '一向聴'
    let note = ''
    if (d.mentsu >= 3 && pairs.length >= 1 && taatsu.length === 0) {
      name = 'くっつき一向聴'
      note = '3面子＋雀頭がそろい、残りの浮き牌にくっつく牌を引けばテンパイします。受け入れが広くなりやすい形です。'
    } else if (d.mentsu >= 3 && pairs.length === 0) {
      name = 'ヘッドレス一向聴'
      note = '3面子があり、雀頭がない形です。搭子が対子になる牌も受け入れになります。'
    } else if (d.mentsu === 2 && pairs.length >= 1 && taatsu.length >= 2) {
      const allRyanmen = taatsu.every((b) => b.type === 'ryanmen')
      name = allRyanmen ? '両面両面の一向聴' : '2面子2搭子＋雀頭の一向聴'
      note = allRyanmen ? '2つの両面のどちらが入っても両面待ちのテンパイになる、理想的な形です。' : '残る搭子の形で、テンパイ時の待ちの良さが決まります。'
    } else if (d.mentsu === 2 && pairs.length >= 2) {
      name = '対子が2つある一向聴'
      note = '対子が刻子になる牌も受け入れです。テンパイ時にシャンポン待ちになりやすい形です。'
    }
    const vis = v.visibleOutside
    let total = 0
    const acc: Accept[] = []
    for (let k = 0; k < 34; k++) {
      if (c[k] >= 4) continue
      c[k]++
      const s = shantenDetail(c, v.myMeldCount).best
      c[k]--
      if (s < 1) {
        const left = Math.max(0, 4 - c[k] - vis[k])
        acc.push({ kind: k, left })
        total += left
      }
    }
    return {
      ruleId: this.id,
      category: this.category,
      title: name,
      importance: this.importance,
      reason: calc(`打牌後の手が一向聴です（面子${d.mentsu}・搭子${taatsu.length}・対子${pairs.length}）。`),
      explain: [name === '一向聴' ? calc('この手の一向聴の形です。') : rule(note), calc(`テンパイになる牌：${acceptText(acc)}`)],
      numbers: [calc(`受け入れ${acc.length}種${total}枚`)],
      caution: [heur('受け入れの枚数だけでなく、テンパイしたときの待ちの良さ（両面かどうか）も大切です。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: [...taatsu.flatMap((b) => b.kinds), ...pairs.flatMap((b) => b.kinds)] }],
      assess: 'info',
      dedupeKey: `eff.iishanten:${name}:${acc.map((a) => a.kind).join(',')}`,
    }
  },
}

// ---------- 待ちの形（多面張・ノベタン・亜両面など） ----------
const waitRule: CoachRule = {
  id: 'eff.wait',
  category: '多面張・ノベタン・亜両面',
  difficulty: 2,
  importance: 3,
  timings: ['discard', 'tenpai', 'manual'],
  condition: '自分の手がテンパイしたとき、待ちの形と残り枚数を示す',
  exceptions: 'なし',
  cooldown: 2,
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c) return null
    if (shantenDetail(c.slice(), v.myMeldCount).best !== 0) return null
    const ws = waitShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    if (ws.length === 0) return null
    const name = waitName(ws)
    const total = ws.reduce((a, b) => a + b.left, 0)
    const own = myDiscardKinds(ctx)
    const furiten = ws.some((w) => own.has(w.kind))
    const DESC: Record<string, string> = {
      多面張: '3種類以上の牌で和了れる待ちです。',
      ノベタン: '4枚の連続形（例：2345）の両端で和了れる単騎待ちです。',
      両面: '2種類の牌で和了れる、基本の良い待ちです。',
      シャンポン: '2つの対子のどちらかが刻子になれば和了れる待ちです。',
      嵌張: '真ん中の1種類だけで和了れる待ちです。',
      辺張: '端の1種類だけで和了れる待ちです。',
      単騎: '雀頭の1枚を待つ待ちです。待つ牌を選びやすいのが特徴です。',
      複合: 'いくつかの待ちの形が組み合わさった待ちです。',
    }
    return {
      ruleId: this.id,
      category: name === '単騎' ? '単騎待ちの選択' : '多面張・ノベタン・亜両面',
      title: `テンパイ：${name}待ち`,
      importance: furiten ? 5 : this.importance,
      reason: calc(`テンパイしました。待ちは ${ws.map((w) => kindText(w.kind)).join('・')} です。`),
      explain: [rule(DESC[name] ?? ''), ...ws.map((w) => calc(`${kindText(w.kind)}：${w.shapes.join('・')}（残り${w.left}枚）`))],
      numbers: [calc(`待ちの残り枚数：合計${total}枚（自分から見えていない枚数）`)],
      caution: furiten ? [rule('待ちの牌を自分で捨てているので、フリテンです。ロンはできず、ツモでしか和了れません。')] : [heur('残り枚数は他家の手の中にある牌も含みます。実際に山に残っているとは限りません。')],
      highlights: [],
      assess: 'info',
      dedupeKey: `eff.wait:${ws.map((w) => w.kind).join(',')}`,
    }
  },
}

export const EFFICIENCY_RULES: CoachRule[] = [shantenRule, acceptRule, fiveBlockRule, isolatedRule, shapeRule, taatsuRule, iishantenRule, waitRule]

