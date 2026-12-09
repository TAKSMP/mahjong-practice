// 【01 牌効率・5ブロック】
import { shantenDetail } from '../../engine/shanten'
import { kindOf, numOf, suitOf, isHonor, type Kind } from '../../engine/tiles'
import { clearLoss, closeToBest, counts14, options } from '../analyze'
import { countsOf, decompose, isolatedKinds, isolatedPotential, kindText, kindsText, type Block } from '../hand'
import type { CoachMatch, CoachRule } from '../types'
import { acceptText, bestGroup, calc, heur, mk, optLine, rule, shText } from './common'

export const TAATSU: Block['type'][] = ['ryanmen', 'kanchan', 'penchan']
export const BLOCK_NAME: Record<string, string> = { ryanmen: '両面', kanchan: '嵌張', penchan: '辺張', pair: '対子' }
const NAME = BLOCK_NAME
/** 搭子が完成する牌 */
export function completers(b: Block): Kind[] {
  const [a, c] = b.kinds
  if (b.type === 'pair') return [a]
  if (b.type === 'kanchan') return [a + 1]
  if (b.type === 'penchan') return numOf(a) === 1 ? [c + 1] : [a - 1]
  return [a - 1, c + 1]
}
export const leftOf = (k: Kind, own: number[], vis: number[]) => Math.max(0, 4 - own[k] - vis[k])

// MJ-01-001：配牌時の全体像
const dealRule: CoachRule = {
  id: 'eff.deal',
  category: '5ブロック理論',
  difficulty: 1,
  importance: 2,
  timings: ['deal'],
  condition: '配牌が終わったとき',
  exceptions: 'なし',
  cooldown: 0,
  catalogIds: ['MJ-01-001'],
  detect(ctx) {
    const v = ctx.view
    const c = countsOf(v.handKinds)
    const det = shantenDetail(c.slice(), v.myMeldCount)
    const d = decompose(c.slice(), v.myMeldCount)[0]
    if (!d) return null
    const pairs = d.blocks.filter((b) => b.type === 'pair').length
    const taatsu = d.blocks.filter((b) => TAATSU.includes(b.type)).length
    return mk(this, {
      title: '配牌：4面子1雀頭＝5ブロック',
      reason: calc(`配牌は通常の形で${shText(det.normal)}（七対子${det.chiitoi}・国士${det.kokushi}シャンテン）です。`),
      explain: [
        rule('通常の和了形は4面子1雀頭です。面子・搭子・対子を合わせた「ブロック」を5つ作るつもりで手を組みます。'),
        calc(`今の手：面子${d.mentsu}・搭子${taatsu}・対子${pairs}（ブロック${d.mentsu + taatsu + pairs}つ）`),
        rule('七対子（7種類の対子）と国士無双（么九牌13種）は別の和了形です。'),
      ],
      dedupeKey: `eff.deal:${v.roundNo}`,
      catalogIds: ['MJ-01-001'],
    })
  },
}

// MJ-01-013 / 014 / 016：何切るの比較
const shantenRule: CoachRule = {
  id: 'eff.shanten',
  category: '牌効率',
  difficulty: 1,
  importance: 1,
  timings: ['draw', 'manual'],
  condition: '自分の手番（14枚）で、シャンテン数と打牌候補を計算する',
  exceptions: 'リーチ後（ツモ切りのみ）は出さない',
  cooldown: 0,
  catalogIds: ['MJ-01-013', 'MJ-01-014', 'MJ-01-016'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const opts = options(ctx)
    const c = counts14(ctx)
    if (!opts || !c || opts.length === 0) return null
    const best = bestGroup(opts)
    const det = shantenDetail(c.slice(), v.myMeldCount)
    const ids = ['MJ-01-013']
    const explain = [calc(`今の手（14枚）：通常の形 ${det.normal <= -1 ? '和了' : `${det.normal}シャンテン`}${v.myMeldCount === 0 ? `、七対子 ${det.chiitoi}シャンテン、国士無双 ${det.kokushi}シャンテン` : ''}`)]
    if (v.myMeldCount === 0 && det.chiitoi < det.normal) explain.push(calc('七対子のほうがシャンテン数が少ない手です。対子の多さを意識しましょう。'))
    if (v.myMeldCount === 0 && det.kokushi < det.normal && det.kokushi <= 3) explain.push(calc('国士無双のほうがシャンテン数が少ない手です。'))
    const caution = [heur('打点（ドラ・役）や守備を優先して、あえて受け入れの少ない打牌を選ぶこともあります。')]
    if (best.every((o) => o.isDora || v.hand.some((t) => kindOf(t) === o.kind && v.redTiles.includes(t)))) {
      ids.push('MJ-01-014')
      caution.unshift(heur('牌効率だけの1位はドラ（赤）を切る打牌です。打点を考えた総合判断では、ドラを残す選択も有力です。'))
    }
    const same = opts.slice(0, 4).filter((o) => o.shanten === opts[0].shanten)
    for (let i = 0; i < same.length; i++)
      for (let j = i + 1; j < same.length; j++)
        if (same[i].accept.length === same[j].accept.length && same[i].acceptTotal !== same[j].acceptTotal && !ids.includes('MJ-01-016')) {
          ids.push('MJ-01-016')
          explain.push(calc(`${kindText(same[i].kind)}切りと${kindText(same[j].kind)}切りは受け入れの種類が同じ${same[i].accept.length}種ですが、見えている牌を除くと残り${same[i].acceptTotal}枚と${same[j].acceptTotal}枚で差があります。`))
        }
    return mk(this, {
      title: '牌効率：何を切るか',
      reason: calc(`切ったあと${shText(opts[0].shanten)}になる打牌が最も進みます。`),
      explain,
      recommend: calc(`牌効率の1位：${best.map((o) => kindText(o.kind)).join(' / ')} 切り（受け入れ${best[0].acceptTotal}枚）`),
      why: [calc('まずシャンテン数を比べ、同じなら残っている受け入れ枚数、良形率を比べています。')],
      compare: opts.slice(0, 4).map((o) => calc(optLine(o))),
      caution,
      highlights: [{ role: 'recommend', where: 'hand', kinds: best.map((o) => o.kind) }],
      dedupeKey: `eff.shanten:${opts[0].shanten}:${best.map((o) => o.kind).join(',')}`,
      catalogIds: ids,
    })
  },
}

// MJ-01-013 / 015：選んだ・切った牌の受け入れ比較
const acceptRule: CoachRule = {
  id: 'eff.accept',
  category: '受け入れ枚数',
  difficulty: 1,
  importance: 4,
  timings: ['select', 'discard'],
  condition: '選んだ（切った）牌の受け入れ枚数が、最も多い打牌より少ないとき',
  exceptions: 'リーチ中・他家のリーチに対する守備・ドラを残す打牌は誤答にしない',
  cooldown: 0,
  catalogIds: ['MJ-01-013', 'MJ-01-015'],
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
    let assess: CoachMatch['assess'] = ok ? 'good' : clearLoss(chosen, best) ? 'mistake' : 'acceptable'
    if (assess === 'mistake' && (riichiOther || best.isDora)) assess = 'acceptable'
    const selecting = ctx.timing === 'select'
    if (ok)
      return mk(this, {
        title: '受け入れ枚数',
        importance: 0,
        silent: true,
        reason: calc(`${kindText(k)}切りは受け入れ${chosen.acceptTotal}枚で、最多（${best.acceptTotal}枚）とほぼ同じです。`),
        explain: [calc(optLine(chosen))],
        assess: selecting ? 'info' : 'good',
        dedupeKey: `eff.accept:ok:${k}`,
        catalogIds: ['MJ-01-013'],
      })
    const shBack = chosen.shanten > best.shanten
    const explain = [calc(optLine(chosen)), calc(`最善：${optLine(best)}`)]
    if (shBack) explain.unshift(calc(`${kindText(k)}を切ると${shText(chosen.shanten)}に戻ります（シャンテン戻し）。`))
    const caution = []
    const ids = ['MJ-01-013']
    if (riichiOther) caution.push(heur('他家がリーチしています。安全を優先して受け入れを落とすのは、よくある判断です。'))
    if (best.isDora) {
      ids.push('MJ-01-015')
      caution.push(heur(`最善の ${kindText(best.kind)} はドラです。打点のために残す判断もあります（受け入れ${best.acceptTotal - chosen.acceptTotal}枚の損と比べます）。`))
    }
    caution.push(heur('受け入れの数だけでなく、良形になりやすさ・打点・安全度でも打牌は変わります。'))
    return mk(this, {
      title: shBack ? 'シャンテン戻しに注意' : '受け入れ枚数のロス',
      // 小さなロスは記録中心（上級者モードでのみ表示）。明らかなロス・シャンテン戻しは表示
      importance: shBack ? 5 : clearLoss(chosen, best) ? 4 : 1,
      reason: calc(`${selecting ? '選んだ' : '切った'} ${kindText(k)} は、受け入れ${chosen.acceptTotal}枚。最多の打牌は${best.acceptTotal}枚です（差 ${best.acceptTotal - chosen.acceptTotal}枚）。`),
      explain,
      recommend: calc(`受け入れ最多：${group.map((o) => kindText(o.kind)).join(' / ')} 切り`),
      why: [calc(`有効牌：${acceptText(best.accept)}`)],
      compare: opts.slice(0, 3).map((o) => calc(optLine(o))),
      numbers: [calc('受け入れ枚数は、自分の手牌と場に見えている牌を除いて数えています（山に残っている確定数ではありません）。')],
      caution,
      highlights: [{ role: 'recommend', where: 'hand', kinds: group.map((o) => o.kind) }],
      assess: selecting ? 'info' : assess,
      dedupeKey: `eff.accept:${k}:${best.kind}:${v.turn}`,
      catalogIds: ids,
    })
  },
}

// MJ-01-002 / 003 / 004：5ブロック
const fiveBlockRule: CoachRule = {
  id: 'eff.fiveblock',
  category: '5ブロック理論',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '序盤の一向聴以前で、ブロックが6つ以上（浮き牌なし）・5つ（浮き牌あり）・4つ以下（浮き牌あり）のとき',
  exceptions: '七対子・国士に向かう手、リーチ中は出さない',
  cooldown: 3,
  catalogIds: ['MJ-01-002', 'MJ-01-003', 'MJ-01-004'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.turn > 10) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.normal < 1 || det.chiitoi < det.normal) return null
    // 分け方が複数あるときは、すべての分け方を比べ、搭子をいちばん多く取れる分け方で数える（何通りあるかも示す）
    const ds = decompose(c.slice(), v.myMeldCount)
    if (ds.length === 0) return null
    const count = (d: (typeof ds)[number]) => d.mentsu + d.blocks.filter((b) => TAATSU.includes(b.type) || b.type === 'pair').length
    const d = ds.reduce((a, b) => (count(b) > count(a) ? b : a), ds[0])
    const pairs = d.blocks.filter((b) => b.type === 'pair').length
    const taatsuBlocks = d.blocks.filter((b) => TAATSU.includes(b.type))
    const blocks = count(d)
    const best = opts[0]
    const iso = isolatedKinds(c)
    if (blocks >= 6 && iso.length === 0) {
      const weak = taatsuBlocks.filter((b) => b.type !== 'ryanmen')
      const cand = opts.filter((o) => closeToBest(o, best) && (weak.length ? weak : taatsuBlocks).some((b) => b.kinds.includes(o.kind)))
      if (cand.length === 0) return null
      return mk(this, {
        title: '5ブロック理論：ブロックが多すぎる',
        reason: calc(`面子${d.mentsu}・搭子${taatsuBlocks.length}・対子${pairs}で、ブロックが${blocks}つあります。和了の形は4面子1雀頭＝5ブロックです。`),
        explain: [
          heur('ブロックが6つ以上あるときは、弱い搭子（辺張・嵌張）を1つ外して、残りのブロックを強くするのが基本です。'),
          calc(`弱い搭子：${weak.map((b) => kindsText(b.kinds)).join('、') || 'なし（両面だけ）'}`),
          calc(ds.length > 1 ? `この手の分け方は${ds.length}通りあります（ブロック数は分け方によって${Math.min(...ds.map(count))}〜${Math.max(...ds.map(count))}つ）。` : 'この手の分け方は1通りです。'),
        ],
        recommend: calc(`推奨：${cand.map((o) => kindText(o.kind)).join(' / ')} 切り（搭子を外す）`),
        why: [calc(`${optLine(cand[0])}。最多の受け入れ（${best.acceptTotal}枚）とほぼ同じです。`)],
        caution: [heur('ドラや役に絡む搭子は残す、浮き牌を残して手を広げる、などの例外があります。')],
        highlights: [
          { role: 'shape', where: 'hand', kinds: weak.flatMap((b) => b.kinds) },
          { role: 'recommend', where: 'hand', kinds: cand.map((o) => o.kind) },
        ],
        dedupeKey: `eff.fiveblock:over:${blocks}:${weak.map((b) => b.kinds.join('-')).join('|')}`,
        catalogIds: ['MJ-01-002'],
      })
    }
    if (blocks === 5 && iso.length >= 1) {
      const pot = iso.map((k) => ({ k, ...isolatedPotential(k, c, v.visibleOutside) })).sort((a, b) => a.total - b.total)
      const cand = pot.filter((p) => { const o = opts.find((x) => x.kind === p.k); return o && closeToBest(o, best) })
      if (cand.length === 0) return null
      return mk(this, {
        title: '5ブロック理論：5ブロックがそろった',
        importance: 2,
        reason: calc(`面子${d.mentsu}・搭子${taatsuBlocks.length}・対子${pairs}で5ブロックがそろい、浮き牌が${iso.length}枚あります。`),
        explain: [heur('5ブロックがそろったら、余った孤立牌は整理していく候補です。くっつきやすさ・ドラ・安全度で残す順を決めます。'), ...pot.map((p) => calc(`${kindText(p.k)}：くっつく牌の残り${p.total}枚`))],
        recommend: calc(`整理の候補：${cand.map((p) => kindText(p.k)).join(' / ')}`),
        caution: [heur('他家のリーチに備えて、安全牌を1枚残す選択もあります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: cand.map((p) => p.k) }],
        dedupeKey: `eff.fiveblock:five:${iso.join(',')}`,
        catalogIds: ['MJ-01-004'],
      })
    }
    if (blocks <= 4 && iso.length > 0) {
      return mk(this, {
        title: '5ブロック理論：ブロックが足りない',
        importance: 2,
        reason: calc(`面子と搭子（対子を含む）が${blocks}つで、5ブロックに足りません。`),
        explain: [heur('ブロックが足りないうちは、浮き牌（孤立牌）を残し、くっついて搭子になるのを待ちます。外すのは、くっつきにくい孤立牌からが基本です。')],
        recommend: calc(`受け入れ最多：${bestGroup(opts).map((o) => kindText(o.kind)).join(' / ')} 切り`),
        compare: opts.slice(0, 3).map((o) => calc(optLine(o))),
        caution: [heur('字牌の役牌やドラは、くっつきにくくても残す価値があります。')],
        highlights: [{ role: 'recommend', where: 'hand', kinds: bestGroup(opts).map((o) => o.kind) }],
        dedupeKey: `eff.fiveblock:under:${blocks}`,
        catalogIds: ['MJ-01-003'],
      })
    }
    return null
  },
}

// MJ-01-005〜008：ツモで新しくできた搭子・対子
const newTaatsuRule: CoachRule = {
  id: 'eff.newTaatsu',
  category: '受け入れ枚数',
  difficulty: 1,
  importance: 2,
  timings: ['draw'],
  condition: 'ツモった牌で、孤立牌が両面・嵌張・辺張の搭子や対子に変わったとき',
  exceptions: 'リーチ中は出さない',
  cooldown: 2,
  catalogIds: ['MJ-01-005', 'MJ-01-006', 'MJ-01-007', 'MJ-01-008'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.drawn === null) return null
    const c = counts14(ctx)
    if (!c) return null
    const d = kindOf(v.drawn)
    const before = c.slice()
    before[d]--
    const iso = new Set(isolatedKinds(before))
    const partners: { k: Kind; type: Block['type'] }[] = []
    if (iso.has(d) && before[d] === 1) partners.push({ k: d, type: 'pair' })
    if (!isHonor(d) && before[d] === 0) {
      for (const off of [-1, 1, -2, 2]) {
        const k = d + off
        if (k < 0 || k >= 27 || suitOf(k) !== suitOf(d) || !iso.has(k)) continue
        const lo = Math.min(k, d)
        const type: Block['type'] = Math.abs(off) === 2 ? 'kanchan' : numOf(lo) === 1 || numOf(lo) === 8 ? 'penchan' : 'ryanmen'
        partners.push({ k, type })
      }
    }
    if (partners.length === 0) return null
    const p = partners[0]
    const blk: Block = { type: p.type, kinds: p.type === 'pair' ? [d, d] : [Math.min(p.k, d), Math.max(p.k, d)] }
    const comp = completers(blk)
    const total = comp.reduce((a, k) => a + leftOf(k, c, v.visibleOutside), 0)
    const ID = { ryanmen: 'MJ-01-005', kanchan: 'MJ-01-006', penchan: 'MJ-01-007', pair: 'MJ-01-008' } as Record<string, string>
    const BASE = { ryanmen: '基本2種8枚', kanchan: '基本1種4枚', penchan: '基本1種4枚', pair: '刻子になる牌は最大2枚' } as Record<string, string>
    return mk(this, {
      title: `${NAME[p.type]}ができた`,
      reason: calc(`ツモった ${kindText(d)} で ${kindsText(blk.kinds)} の${NAME[p.type]}ができました。`),
      explain: [rule(`${NAME[p.type]}が${p.type === 'pair' ? '刻子' : '順子'}になる牌は ${comp.map(kindText).join('・')}（${BASE[p.type]}）。`), calc(`見えている牌を除くと、残り${total}枚です（${comp.map((k) => `${kindText(k)}${leftOf(k, c, v.visibleOutside)}枚`).join('・')}）。`)],
      highlights: [{ role: 'shape', where: 'hand', kinds: blk.kinds }],
      dedupeKey: `eff.newTaatsu:${blk.kinds.join(',')}`,
      catalogIds: [ID[p.type]],
    })
  },
}

// MJ-01-009〜012 / MJ-05-010 / 011：ターツ選択
const taatsuRule: CoachRule = {
  id: 'eff.taatsu',
  category: 'ターツ選択',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '搭子を1つ外す局面（ブロック6つ以上）で、外す搭子の候補が2つ以上あるとき',
  exceptions: '七対子狙い・リーチ中は対象外',
  cooldown: 3,
  catalogIds: ['MJ-01-009', 'MJ-01-010', 'MJ-01-011', 'MJ-01-012', 'MJ-05-010', 'MJ-05-011'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0 || opts[0].shanten < 1) return null
    const d = decompose(c.slice(), v.myMeldCount)[0]
    if (!d) return null
    const taatsu = d.blocks.filter((b) => TAATSU.includes(b.type))
    const pairs = d.blocks.filter((b) => b.type === 'pair')
    if (d.mentsu + taatsu.length + pairs.length < 6 || taatsu.length < 2) return null
    const cands = [...taatsu, ...(pairs.length >= 2 ? pairs : [])]
    const rows = cands
      .map((b) => ({ b, best: opts.filter((o) => b.kinds.includes(o.kind)).sort((x, y) => x.shanten - y.shanten || y.acceptTotal - x.acceptTotal)[0] }))
      .filter((r) => r.best)
    if (rows.length < 2) return null
    rows.sort((x, y) => x.best.shanten - y.best.shanten || y.best.acceptTotal - x.best.acceptTotal)
    const pick = rows[0]
    const ids = ['MJ-01-009']
    const explain = rows.map((r) => calc(`${NAME[r.b.type]} ${kindsText(r.b.kinds)} を外す（${kindText(r.best.kind)}切り）→ ${shText(r.best.shanten)}、受け入れ${r.best.acceptTotal}枚`))
    if (pairs.length === 0) {
      ids.push('MJ-01-010')
      explain.push(heur('雀頭がない手です。対子が雀頭になる受け入れ（同じ牌を引く）も大切に評価します。'))
    } else {
      ids.push('MJ-01-011')
      explain.push(heur('雀頭がある手です。面子を完成させる受け入れ（両面など）を優先して評価します。'))
      if (pairs.length >= 2 && taatsu.some((b) => b.type === 'ryanmen')) {
        ids.push('MJ-05-010')
        explain.push(heur('雀頭があるときは、2つ目の対子より両面のほうが有力な場合が多いです（対子が刻子になる牌は最大2枚、両面は最大8枚）。'))
      }
    }
    const rm = taatsu.filter((b) => b.type === 'ryanmen')
    for (let i = 0; i < rm.length; i++)
      for (let j = i + 1; j < rm.length; j++) {
        const common = completers(rm[i]).filter((k) => completers(rm[j]).includes(k))
        if (common.length && !ids.includes('MJ-01-012')) {
          ids.push('MJ-01-012')
          explain.push(rule(`${kindsText(rm[i].kinds)} と ${kindsText(rm[j].kinds)} は ${common.map(kindText).join('・')} の受け入れが重なっています。重なった分は1回しか数えません。`))
        }
        const ti = completers(rm[i]).reduce((a, k) => a + leftOf(k, c, v.visibleOutside), 0)
        const tj = completers(rm[j]).reduce((a, k) => a + leftOf(k, c, v.visibleOutside), 0)
        if (ti !== tj && !ids.includes('MJ-05-011')) {
          ids.push('MJ-05-011')
          explain.push(calc(`同じ両面でも、残り枚数は ${kindsText(rm[i].kinds)} が${ti}枚、${kindsText(rm[j].kinds)} が${tj}枚と違います。`))
        }
      }
    return mk(this, {
      title: 'ターツ選択',
      reason: calc(`ブロックが${d.mentsu + taatsu.length + pairs.length}つあり、搭子か対子を1つ外す局面です。`),
      explain,
      recommend: calc(`受け入れで比べた候補：${NAME[pick.b.type]} ${kindsText(pick.b.kinds)} を外す（${kindText(pick.best.kind)}切り）`),
      why: [heur('一般に、両面＞嵌張≧辺張の順に強い搭子です。打点・残り枚数・雀頭の有無・守備で逆転することがあります。'), calc('ここでは実際の受け入れ枚数で比べています。')],
      caution: [heur('ドラや役（タンヤオ・一気通貫など）に絡む搭子は、受け入れが少なくても残すことがあります。')],
      highlights: [
        { role: 'shape', where: 'hand', kinds: cands.flatMap((b) => b.kinds) },
        { role: 'recommend', where: 'hand', kinds: [pick.best.kind] },
      ],
      dedupeKey: `eff.taatsu:${rows.map((r) => r.b.kinds.join('-')).join('|')}`,
      catalogIds: ids,
    })
  },
}

// MJ-01-017：受け入れが残っていない搭子
const deadRule: CoachRule = {
  id: 'eff.dead',
  category: '受け入れ枚数',
  difficulty: 1,
  importance: 4,
  timings: ['draw', 'discard', 'manual'],
  condition: '手の搭子（または2つ目以降の対子）を完成させる牌が、すべて見えている（残り0枚）とき',
  exceptions: 'なし（残り枚数は見えている牌から計算）',
  cooldown: 3,
  catalogIds: ['MJ-01-017'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = countsOf(v.handKinds)
    const d = decompose(c.slice(), v.myMeldCount)[0]
    if (!d) return null
    const pairCount = d.blocks.filter((x) => x.type === 'pair').length
    const dead = d.blocks.filter((b) => (TAATSU.includes(b.type) || (b.type === 'pair' && pairCount >= 2)) && completers(b).every((k) => leftOf(k, c, v.visibleOutside) === 0))
    if (dead.length === 0) return null
    return mk(this, {
      title: '枯れた搭子',
      reason: calc(`${dead.map((b) => `${NAME[b.type]} ${kindsText(b.kinds)}`).join('、')} を完成させる牌は、自分から見えている分ですべてです（残り0枚）。`),
      explain: [calc(`完成に必要な牌：${dead.map((b) => completers(b).map(kindText).join('・')).join(' / ')}`), heur('受け入れのない搭子は、浮き牌と同じです。ほかの形への組み替えを考えます。')],
      highlights: [{ role: 'danger', where: 'hand', kinds: dead.flatMap((b) => b.kinds) }],
      dedupeKey: `eff.dead:${dead.map((b) => b.kinds.join('-')).join('|')}`,
      catalogIds: ['MJ-01-017'],
    })
  },
}

// MJ-01-018：受け入れ最大と良形率のトレードオフ
const tradeoffRule: CoachRule = {
  id: 'eff.tradeoff',
  category: '牌効率',
  difficulty: 3,
  importance: 2,
  timings: ['draw', 'manual'],
  condition: '一向聴に取る打牌で、受け入れ最多の打牌と、良形テンパイになる枚数が最多の打牌が違うとき',
  exceptions: 'リーチ中は出さない',
  cooldown: 3,
  catalogIds: ['MJ-01-018'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const opts = options(ctx)
    if (!opts || opts.length < 2 || opts[0].shanten !== 1) return null
    const cands = opts.filter((o) => o.shanten === 1 && o.goodShapeTotal !== null)
    if (cands.length < 2) return null
    const byAccept = cands[0]
    const byGood = [...cands].sort((a, b) => b.goodShapeTotal! - a.goodShapeTotal!)[0]
    if (byGood.kind === byAccept.kind || byGood.goodShapeTotal! <= byAccept.goodShapeTotal!) return null
    return mk(this, {
      title: 'テンパイ速度と良形のトレードオフ',
      reason: calc(`受け入れ最多は ${kindText(byAccept.kind)} 切り、良形テンパイになる枚数が多いのは ${kindText(byGood.kind)} 切りです。`),
      explain: [calc(optLine(byAccept)), calc(optLine(byGood))],
      why: [heur('テンパイの速さ（受け入れ枚数）と、テンパイしたときの待ちの良さ（良形率）のどちらを重く見るかで打牌が変わります。巡目が早いほど良形を重視しやすいです。')],
      highlights: [{ role: 'recommend', where: 'hand', kinds: [byAccept.kind, byGood.kind] }],
      dedupeKey: `eff.tradeoff:${byAccept.kind}:${byGood.kind}`,
      catalogIds: ['MJ-01-018'],
    })
  },
}

export const EFFICIENCY_RULES: CoachRule[] = [dealRule, shantenRule, acceptRule, fiveBlockRule, newTaatsuRule, taatsuRule, deadRule, tradeoffRule]
