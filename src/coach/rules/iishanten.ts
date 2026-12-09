// 【05 一向聴・ターツ選択】
import { shantenDetail } from '../../engine/shanten'
import { isDragon, isYaochu, type Kind } from '../../engine/tiles'
import { closeToBest, counts13, counts14, decomp13, options } from '../analyze'
import { findShapes, goodShapeTotal, kindText, kindsText, type Accept } from '../hand'
import type { CoachRule } from '../types'
import { acceptText, calc, heur, mk, optLine, rule } from './common'
import { leftOf, TAATSU } from './efficiency'

// MJ-05-001〜007：一向聴の形
const iishantenRule: CoachRule = {
  id: 'eff.iishanten',
  category: '一向聴の形',
  difficulty: 2,
  importance: 3,
  timings: ['discard', 'manual'],
  condition: '打牌後の13枚が通常の形の一向聴のとき、形の種類・受け入れ・良形テンパイになる枚数を示す',
  exceptions: '七対子・国士の一向聴は通常形の分類をしない（七対子は別ルール）',
  cooldown: 4,
  catalogIds: ['MJ-05-001', 'MJ-05-002', 'MJ-05-003', 'MJ-05-004', 'MJ-05-005', 'MJ-05-006', 'MJ-05-007'],
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || v.myRiichi) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.normal !== 1 || det.best !== 1) return null
    const ds = decomp13(ctx) ?? []
    if (ds.length === 0) return null
    const d = [...ds].sort((a, b) => b.mentsu - a.mentsu)[0]
    const taatsu = d.blocks.filter((b) => TAATSU.includes(b.type))
    const pairs = d.blocks.filter((b) => b.type === 'pair')
    const acc: Accept[] = []
    let total = 0
    for (let k = 0; k < 34; k++) {
      if (c[k] >= 4) continue
      c[k]++
      const s = shantenDetail(c, v.myMeldCount).best
      c[k]--
      if (s < 1) {
        const left = leftOf(k, c, v.visibleOutside)
        acc.push({ kind: k, left })
        total += left
      }
    }
    const good = goodShapeTotal(c.slice(), v.myMeldCount, v.visibleOutside, acc)
    let name = '一向聴'
    let note = ''
    const ids: string[] = []
    const shapes = findShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    const ryanmen = taatsu.filter((b) => b.type === 'ryanmen').length
    if (d.mentsu === 2 && pairs.length >= 1 && shapes.some((s) => s.name === '両面対子') && good === total && total > 0) {
      name = '完全一向聴'
      note = '2面子＋雀頭＋両面＋両面と対子の複合形の一向聴です。どの受け入れを引いても両面以上のテンパイが取れます（下の計算で確認済み）。'
      ids.push('MJ-05-001')
    } else if (d.mentsu >= 3 && pairs.length >= 1 && taatsu.length === 0) {
      name = 'くっつき一向聴'
      note = '3面子＋雀頭がそろい、残りの浮き牌にくっつく牌を引けばテンパイします。'
      ids.push('MJ-05-006')
    } else if (d.mentsu >= 3 && pairs.length === 0) {
      name = 'ヘッドレス一向聴'
      note = '3面子＋搭子2組で、雀頭がない形です。搭子が対子になる牌も受け入れになります。'
      ids.push('MJ-05-007')
    } else if (d.mentsu === 2 && taatsu.length >= 2) {
      if (ryanmen >= 2) (name = '両面・両面の一向聴'), (note = '2つの両面のどちらが入っても両面待ちのテンパイになりやすい形です。'), ids.push('MJ-05-002')
      else if (ryanmen === 1) (name = '両面・愚形の一向聴'), (note = '愚形（嵌張・辺張）が先に埋まれば両面待ちのテンパイになります。'), ids.push('MJ-05-003')
      else (name = '愚形・愚形の一向聴'), (note = '愚形が残りやすい形です。良形への変化（嵌張→両面など）も比べます。'), ids.push('MJ-05-004')
    }
    if (pairs.length >= 2) {
      ids.push('MJ-05-005')
      note += ' 対子が2組あり、対子が刻子になる牌も受け入れに含まれます。'
    }
    if (ids.length === 0) ids.push('MJ-05-003')
    return mk(this, {
      title: name,
      reason: calc(`打牌後の手が一向聴です（面子${d.mentsu}・搭子${taatsu.length}・対子${pairs.length}）。`),
      explain: [rule(note.trim() || 'この手の一向聴の形です。'), calc(`テンパイになる牌：${acceptText(acc)}`)],
      numbers: [calc(`受け入れ${acc.length}種${total}枚、そのうち両面以上のテンパイが取れる牌${good}枚`)],
      caution: [heur('受け入れの枚数だけでなく、テンパイしたときの待ちの良さ（両面かどうか）も大切です。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: [...taatsu.flatMap((b) => b.kinds), ...pairs.flatMap((b) => b.kinds)] }],
      dedupeKey: `eff.iishanten:${name}:${acc.map((a) => a.kind).join(',')}`,
      catalogIds: ids,
    })
  },
}

/** その相手の捨て牌にある（ロンされない）牌か */
const genbutsuFor = (seat: number, k: Kind, v: { players: { discards: { kind: Kind }[] }[] }) => v.players[seat].discards.some((d) => d.kind === k)

// MJ-05-009：目いっぱい vs 安全牌を残す
const safetyKeepRule: CoachRule = {
  id: 'iis.safetyKeep',
  category: 'ターツ選択',
  difficulty: 3,
  importance: 3,
  timings: ['draw'],
  condition: '他家がリーチまたは2副露以上で、受け入れ最多の打牌が手の中の安全牌（その相手の現物）を切る打牌のとき',
  exceptions: '現物以外の安全度（スジ・壁など）は第4段階で評価する',
  cooldown: 3,
  catalogIds: ['MJ-05-009'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const opts = options(ctx)
    if (!opts || opts.length < 2 || opts[0].shanten > 1) return null
    const threats = v.players.filter((p) => p.seat !== 0 && (p.riichi || p.melds.length >= 2)).map((p) => p.seat)
    if (threats.length === 0) return null
    const safe = (k: Kind) => threats.every((s) => genbutsuFor(s, k, v))
    const best = opts[0]
    if (!safe(best.kind)) return null
    const keep = opts.find((o) => o.kind !== best.kind && !safe(o.kind) && closeToBest(o, best))
    if (!keep) return null
    return mk(this, {
      title: '目いっぱいか、安全牌を残すか',
      reason: calc(`受け入れ最多の ${kindText(best.kind)} は、${threats.map((s) => ['', '下家', '対面', '上家'][s]).join('・')}の現物（安全牌）です。`),
      explain: [calc(optLine(best)), calc(optLine(keep)), rule(`${kindText(best.kind)}はその相手の捨て牌にあるので、その相手にはロンされません。`)],
      why: [heur('相手の攻撃が見えているときは、受け入れを少し落としてでも安全牌を1枚残し、危ない牌を引いたときに降りられるようにする考え方があります。')],
      highlights: [{ role: 'safe', where: 'hand', kinds: [best.kind] }, { role: 'recommend', where: 'hand', kinds: [keep.kind] }],
      dedupeKey: `iis.safetyKeep:${best.kind}:${keep.kind}`,
      catalogIds: ['MJ-05-009'],
    })
  },
}

// MJ-05-012：対子どうしの比較
const pairChoiceRule: CoachRule = {
  id: 'iis.pairChoice',
  category: 'ターツ選択',
  difficulty: 2,
  importance: 2,
  timings: ['draw', 'manual'],
  condition: '対子が3組以上あり、対子を1つ崩す候補が受け入れ最多とほぼ同じとき',
  exceptions: '七対子狙いの手は七対子のルールで扱う',
  cooldown: 4,
  catalogIds: ['MJ-05-012'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0 || opts[0].shanten < 1) return null
    const pairKinds = c.map((n, k) => (n === 2 ? k : -1)).filter((k) => k >= 0)
    if (pairKinds.length < 3) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.chiitoi < det.normal) return null
    const rows = pairKinds
      .map((k) => ({ k, o: opts.find((x) => x.kind === k)! }))
      .filter((r) => r.o && closeToBest(r.o, opts[0]))
    if (rows.length === 0) return null
    const val = (k: Kind) => [isDragon(k) || k === 27 + v.roundWind || k === 27 + v.seatWind ? '役牌' : '', v.doraKinds.includes(k) ? 'ドラ' : ''].filter(Boolean).join('・')
    return mk(this, {
      title: '残す対子の選び方',
      reason: calc(`対子が${pairKinds.length}組あります（${pairKinds.map(kindText).join('・')}）。`),
      explain: pairKinds.map((k) => calc(`${kindText(k)}：刻子になる牌の残り${leftOf(k, c, v.visibleOutside)}枚${val(k) ? `（${val(k)}）` : ''}`)),
      recommend: calc(`崩す候補：${rows.map((r) => kindText(r.k)).join(' / ')}`),
      why: [heur('同じ対子なら、役牌・ドラ・残り枚数・鳴きやすさで比べて、価値の低い対子から崩します。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: pairKinds }],
      dedupeKey: `iis.pairChoice:${pairKinds.join(',')}`,
      catalogIds: ['MJ-05-012'],
    })
  },
}

// MJ-05-013：タンヤオへの移行
const tanyaoRule: CoachRule = {
  id: 'iis.tanyao',
  category: 'ターツ選択',
  difficulty: 2,
  importance: 2,
  timings: ['draw'],
  condition: '么九牌を切れば手が中張牌だけ（タンヤオ確定）になり、受け入れの減り方が小さい（4枚以内）とき',
  exceptions: '副露していて喰いタンなしのルールでは対象外',
  cooldown: 4,
  catalogIds: ['MJ-05-013'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    if (!v.closed && !v.rules.kuitan) return null
    if (v.myMelds.some((m) => m.kinds.some(isYaochu))) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    const yao = c.map((n, k) => (n > 0 && isYaochu(k) ? k : -1)).filter((k) => k >= 0)
    if (yao.length !== 1 || c[yao[0]] !== 1) return null
    const o = opts.find((x) => x.kind === yao[0])!
    const best = opts[0]
    if (o.shanten !== best.shanten || best.acceptTotal - o.acceptTotal > 4) return null
    return mk(this, {
      title: 'タンヤオへの移行',
      reason: calc(`${kindText(yao[0])}を切ると、手が中張牌（2〜8）だけになります。`),
      explain: [calc(optLine(o)), ...(o.kind !== best.kind ? [calc(`受け入れ最多：${optLine(best)}`)] : [])],
      why: [rule('中張牌だけで和了ればタンヤオ（1翻）がつきます。'), heur(o.kind === best.kind ? '受け入れも最多なので、迷わず切れる場面です。' : `受け入れ${best.acceptTotal - o.acceptTotal}枚の損と、役（タンヤオ）がつく価値を比べます。`)],
      highlights: [{ role: 'recommend', where: 'hand', kinds: [yao[0]] }],
      dedupeKey: `iis.tanyao:${yao[0]}`,
      catalogIds: ['MJ-05-013'],
    })
  },
}

// MJ-05-014：手役（一気通貫・三色同順）を追う損得
const yakuChaseRule: CoachRule = {
  id: 'iis.yakuChase',
  category: 'ターツ選択',
  difficulty: 3,
  importance: 2,
  timings: ['draw'],
  condition: '一気通貫・三色同順の形（2つの順子＋残り1つの搭子）があり、受け入れ最多の打牌がその形を崩すとき',
  exceptions: 'リーチ中は出さない',
  cooldown: 4,
  catalogIds: ['MJ-05-014'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const c = counts14(ctx)
    const opts = options(ctx)
    if (!c || !opts || opts.length === 0) return null
    const has = (k: Kind) => c[k] > 0
    const runOf = (s: number, n: number) => [0, 1, 2].every((i) => has(s * 9 + n - 1 + i))
    const parts: { name: string; kinds: Kind[] }[] = []
    for (let s = 0; s < 3; s++) {
      const runs = [1, 4, 7].filter((n) => runOf(s, n))
      if (runs.length === 2) {
        const miss = [1, 4, 7].find((n) => !runs.includes(n))!
        const kinds = [1, 4, 7].flatMap((n) => [0, 1, 2].map((i) => s * 9 + n - 1 + i)).filter(has)
        if (kinds.length >= 8 && [0, 1, 2].filter((i) => has(s * 9 + miss - 1 + i)).length === 2) parts.push({ name: '一気通貫', kinds })
      }
    }
    for (let n = 1; n <= 7; n++) {
      const suits = [0, 1, 2].filter((s) => runOf(s, n))
      if (suits.length === 2) {
        const other = [0, 1, 2].find((s) => !suits.includes(s))!
        const have = [0, 1, 2].filter((i) => has(other * 9 + n - 1 + i))
        if (have.length === 2) parts.push({ name: '三色同順', kinds: [0, 1, 2].flatMap((s) => [0, 1, 2].map((i) => s * 9 + n - 1 + i)).filter(has) })
      }
    }
    if (parts.length === 0) return null
    const p = parts[0]
    const best = opts[0]
    if (!p.kinds.includes(best.kind)) return null
    const keep = opts.find((o) => !p.kinds.includes(o.kind))
    if (!keep) return null
    return mk(this, {
      title: `${p.name}を追うか`,
      reason: calc(`${p.name}まであと搭子1つの形（${kindsText(p.kinds)}）がありますが、受け入れ最多の ${kindText(best.kind)} 切りはその形を崩します。`),
      explain: [calc(optLine(best)), calc(`形を残す：${optLine(keep)}`)],
      why: [rule(`${p.name}は門前2翻・鳴いて1翻の役です。`), heur('役を追うために良形やテンパイの速さを捨てる損失と、打点の上がり方を比べます。')],
      highlights: [{ role: 'shape', where: 'hand', kinds: p.kinds }],
      dedupeKey: `iis.yakuChase:${p.name}:${best.kind}`,
      catalogIds: ['MJ-05-014'],
    })
  },
}

// MJ-05-015：終盤の一向聴
const lateRule: CoachRule = {
  id: 'iis.late',
  category: '一向聴の形',
  difficulty: 2,
  importance: 2,
  timings: ['draw'],
  condition: '12巡目以降で、自分が一向聴のとき',
  exceptions: 'リーチ中は出さない',
  cooldown: 6,
  catalogIds: ['MJ-05-015'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || v.turn < 12) return null
    const opts = options(ctx)
    if (!opts || opts.length === 0 || opts[0].shanten !== 1) return null
    const riichi = v.players.filter((p) => p.seat !== 0 && p.riichi).length
    return mk(this, {
      title: '終盤の一向聴',
      reason: calc(`${v.turn}巡目で一向聴、山の残りは${v.wallLeft}枚です。`),
      explain: [heur('終盤はテンパイしているかどうかの価値が上がります（流局時のノーテン罰符）。'), heur(riichi ? '他家のリーチがあるので、危険牌を無理に押してまでテンパイを取らない判断も大切です。' : '危険牌を無理に押さない範囲で、テンパイを目指します。')],
      dedupeKey: `iis.late:${v.roundNo}`,
      catalogIds: ['MJ-05-015'],
    })
  },
}

export const IISHANTEN_RULES: CoachRule[] = [iishantenRule, safetyKeepRule, pairChoiceRule, tanyaoRule, yakuChaseRule, lateRule]

