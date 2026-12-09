// 【02 孤立牌・くっつき】
import { isDragon, isHonor, kindOf, numOf, suitOf, type Kind } from '../../engine/tiles'
import { closeToBest, counts14, options } from '../analyze'
import { isolatedKinds, isolatedPotential, kindText, kindsText } from '../hand'
import type { CoachRule } from '../types'
import { calc, heur, mk, optLine, rule } from './common'
import { leftOf } from './efficiency'

/** 孤立牌の種類 → 一覧の ID（数牌 1〜9 は 001〜009、字牌は 010） */
const isoId = (k: Kind) => (isHonor(k) ? 'MJ-02-010' : `MJ-02-00${numOf(k)}`)

// MJ-02-001〜010：ツモった牌が孤立牌
const drawIsoRule: CoachRule = {
  id: 'iso.draw',
  category: '孤立牌の価値',
  difficulty: 1,
  importance: 1,
  timings: ['draw'],
  condition: 'ツモった牌がどの牌ともつながらない孤立牌のとき、くっつく牌と残り枚数を示す',
  exceptions: 'リーチ中・テンパイ・一向聴では出さない（形がほぼ決まっているため）',
  cooldown: 4,
  catalogIds: ['MJ-02-001', 'MJ-02-002', 'MJ-02-003', 'MJ-02-004', 'MJ-02-005', 'MJ-02-006', 'MJ-02-007', 'MJ-02-008', 'MJ-02-009', 'MJ-02-010'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.drawn === null) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0 || opts[0].shanten < 2) return null
    const d = kindOf(v.drawn)
    if (!isolatedKinds(c).includes(d)) return null
    const pot = isolatedPotential(d, c, v.visibleOutside)
    const explain = isHonor(d)
      ? [
          rule(`字牌は同じ牌でしか対子になりません（${kindText(d)}は残り${leftOf(d, c, v.visibleOutside)}枚）。`),
          rule(isDragon(d) || d === 27 + v.roundWind || d === 27 + v.seatWind ? `${kindText(d)}は役牌です。3枚そろえば1翻になります。` : `${kindText(d)}はオタ風（自風でも場風でもない風牌）で、刻子にしても役になりません。`),
        ]
      : [rule(`孤立した${numOf(d)}は、${pot.kinds.map((k) => numOf(k)).sort((a, b) => a - b).join('・')}を引くと対子か搭子になります。`), calc(`くっつく牌：${pot.kinds.map((k) => `${kindText(k)}${leftOf(k, c, v.visibleOutside)}枚`).join('・')}（合計${pot.total}枚）`)]
    return mk(this, {
      title: `孤立牌 ${kindText(d)} のくっつき`,
      reason: calc(`ツモった ${kindText(d)} は、手牌のどの牌ともつながっていません。`),
      explain,
      highlights: [{ role: 'shape', where: 'hand', kinds: [d] }],
      dedupeKey: `iso.draw:${d}`,
      catalogIds: [isoId(d)],
    })
  },
}

// MJ-02-011 / 015 / 016：孤立牌どうしの比較
const isolatedRule: CoachRule = {
  id: 'eff.isolated',
  category: '孤立牌の価値',
  difficulty: 1,
  importance: 2,
  timings: ['select', 'discard', 'manual'],
  condition: '2シャンテン以上で孤立牌が2枚以上あるとき、くっつきやすさ・重なりで比べる',
  exceptions: 'ドラ・役牌・安全牌として残す場合は例外',
  cooldown: 2,
  catalogIds: ['MJ-02-011', 'MJ-02-015', 'MJ-02-016'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0 || opts[0].shanten < 2) return null
    const iso = isolatedKinds(c)
    if (iso.length < 2) return null
    const pot = iso.map((k) => ({ k, ...isolatedPotential(k, c, v.visibleOutside), dora: v.doraKinds.includes(k) })).sort((a, b) => a.total - b.total)
    const lines = pot.map((p) => calc(`${kindText(p.k)}：くっつく牌 ${kindsText(p.kinds)}（残り${p.total}枚）${p.dora ? ' ★ドラ' : ''}`))
    const ids = ['MJ-02-011']
    // 015：同じ色の孤立牌どうしで、くっつく牌が重なる
    for (let i = 0; i < pot.length; i++)
      for (let j = i + 1; j < pot.length; j++) {
        const a = pot[i], b = pot[j]
        if (isHonor(a.k) || isHonor(b.k) || suitOf(a.k) !== suitOf(b.k)) continue
        const common = a.kinds.filter((k) => b.kinds.includes(k) && k !== a.k && k !== b.k)
        if (common.length && !ids.includes('MJ-02-015')) {
          ids.push('MJ-02-015')
          lines.push(calc(`${kindText(a.k)}と${kindText(b.k)}は、くっつく牌の ${common.map(kindText).join('・')} が重なっています。両方残しても受け入れは単純に足し算になりません。`))
        }
      }
    const lowest = pot.filter((p) => !p.dora)[0]
    if (!lowest) return null
    if (ctx.tile !== undefined) {
      const k = kindOf(ctx.tile)
      const mine = pot.find((p) => p.k === k)
      if (!mine) return null
      if (mine.total - lowest.total < 4 || mine.dora) return null
      const optMine = opts.find((o) => o.kind === k)!
      const optLow = opts.find((o) => o.kind === lowest.k)!
      if (!closeToBest(optLow, opts[0])) return null
      ids.push('MJ-02-016')
      return mk(this, {
        title: '孤立牌の価値',
        reason: calc(`${kindText(k)}（くっつく牌${mine.total}枚）より、${kindText(lowest.k)}（${lowest.total}枚）のほうが搭子になりにくい孤立牌です。`),
        explain: [heur('孤立牌の一般的な価値は 3〜7 ＞ 2・8 ＞ 1・9 ＞ オタ風 です。役牌・ドラ・安全牌・手役は例外です。'), ...lines],
        recommend: calc(`くっつきにくい ${kindText(lowest.k)} から切るのが基本です。`),
        compare: [calc(optLine(optMine)), calc(optLine(optLow))],
        caution: [heur('役牌（重なれば役）・ドラ・他家への安全牌として、字牌を残す判断もあります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: [lowest.k] }],
        assess: ctx.timing === 'discard' ? 'acceptable' : 'info',
        dedupeKey: `eff.isolated:${k}:${lowest.k}`,
        catalogIds: ids,
      })
    }
    return mk(this, {
      title: '孤立牌の価値',
      importance: 1,
      reason: calc(`孤立牌が${iso.length}枚あります。`),
      explain: [heur('孤立牌の一般的な価値は 3〜7 ＞ 2・8 ＞ 1・9 ＞ オタ風 です。役牌・ドラ・安全牌・手役は例外です。'), ...lines],
      recommend: calc(`くっつきにくい順：${pot.map((p) => kindText(p.k)).join(' → ')}`),
      highlights: [{ role: 'recommend', where: 'hand', kinds: [lowest.k] }],
      dedupeKey: `eff.isolated:list:${iso.join(',')}`,
      catalogIds: ids,
    })
  },
}

// MJ-02-012〜014：ツモで搭子が良い形に変わる
const transformRule: CoachRule = {
  id: 'iso.transform',
  category: '孤立牌の価値',
  difficulty: 2,
  importance: 2,
  timings: ['draw'],
  condition: 'ツモった牌で、辺張→嵌張、嵌張→両面 に組み替えられるとき（組み替えの打牌が受け入れ最多とほぼ同じ場合）',
  exceptions: 'リーチ中は出さない',
  cooldown: 3,
  catalogIds: ['MJ-02-012', 'MJ-02-013', 'MJ-02-014'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.drawn === null) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    const d = kindOf(v.drawn)
    if (isHonor(d) || c[d] !== 1) return null
    const s = suitOf(d)
    const n = numOf(d)
    const at = (num: number) => (num >= 1 && num <= 9 ? c[s * 9 + num - 1] : 0)
    const found: { from: number[]; to: number[]; cut: number; id: string }[] = []
    // 辺張 12 + 4 → 24（1切り） / 89 + 6 → 68（9切り）
    if (n === 4 && at(1) === 1 && at(2) === 1 && at(3) === 0 && at(5) === 0) found.push({ from: [1, 2], to: [2, 4], cut: 1, id: 'MJ-02-012' })
    if (n === 6 && at(8) === 1 && at(9) === 1 && at(7) === 0 && at(5) === 0) found.push({ from: [8, 9], to: [6, 8], cut: 9, id: 'MJ-02-012' })
    // 嵌張 a・a+2 + 外側 → 両面
    for (const a of [1, 2, 3, 4, 5, 6, 7]) {
      if (at(a) !== 1 || at(a + 1) !== 0 || at(a + 2) !== 1) continue
      const id = a === 2 || a === 6 ? 'MJ-02-013' : 'MJ-02-014'
      if (n === a + 3 && a + 2 >= 2 && a + 3 <= 8) found.push({ from: [a, a + 2], to: [a + 2, a + 3], cut: a, id })
      if (n === a - 1 && a - 1 >= 2) found.push({ from: [a, a + 2], to: [a - 1, a], cut: a + 2, id })
    }
    for (const f of found) {
      const cutK = s * 9 + f.cut - 1
      const o = opts.find((x) => x.kind === cutK)
      if (!o || !closeToBest(o, opts[0])) continue
      const suitName = ['萬', '筒', '索'][s]
      return mk(this, {
        title: '搭子の組み替え',
        reason: calc(`${f.from.join('')}${suitName}に ${kindText(d)} を引いたので、${kindText(cutK)}を切ると ${f.to.join('')}${suitName} に組み替えられます。`),
        explain: [rule(`${f.from.join('')}（${f.from[1] - f.from[0] === 2 ? '嵌張' : '辺張'}）→ ${f.to.join('')}（${f.to[1] - f.to[0] === 2 ? '嵌張' : '両面'}）`), calc(optLine(o))],
        recommend: calc(`${kindText(cutK)} 切りで形を良くする`),
        caution: [heur('ほかの搭子との兼ね合いで、そのまま両方残すほうが受け入れが多いこともあります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: [cutK] }, { role: 'shape', where: 'hand', kinds: f.to.map((x) => s * 9 + x - 1) }],
        dedupeKey: `iso.transform:${f.from.join('')}:${n}`,
        catalogIds: [f.id],
      })
    }
    return null
  },
}

export const ISOLATED_RULES: CoachRule[] = [drawIsoRule, isolatedRule, transformRule]
