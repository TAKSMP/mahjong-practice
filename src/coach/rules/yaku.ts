// 【06 手役・打点】【07 平和・七対子】（テンパイ時・和了時）
// 役・翻・符・点数は対局エンジンの役判定（evaluateWin）の結果をそのまま使う。
import { shantenDetail } from '../../engine/shanten'
import { calcPayment, evaluateWin, type WinResult } from '../../engine/yaku'
import type { Kind } from '../../engine/tiles'
import { counts13 } from '../analyze'
import { kindText } from '../hand'
import type { CoachLine, CoachRule } from '../types'
import { winInputFor } from '../win'
import { calc, heur, mk, rule } from './common'
import { waitingKinds } from '../../engine/shanten'

const SITU = new Set(['ippatsu', 'haitei', 'houtei', 'rinshan', 'chankan', 'doubleRiichi'])
const ONE = ['riichi', 'tsumo', 'tanyao', 'pinfu', 'yakuhai', 'iipeiko']
const TWO = ['chiitoitsu', 'toitoi', 'sanankou', 'sanshokuDoukou']
const THREE_OPEN1 = ['sanshoku', 'ittsu', 'chanta']

interface Eval {
  label: string
  r: WinResult
  points: number
  tsumo: boolean
}

/** 役の構成（役ID＋ドラの数）。役牌は複数ありうる */
function parts(r: WinResult) {
  const ids = r.yaku.map((y) => y.id)
  return { ids, dora: r.dora + r.aka, has: (id: string) => ids.includes(id), count: (id: string) => ids.filter((x) => x === id).length }
}

/** 一覧 06-011〜017 の組み合わせ（翻数はエンジンの計算と照合して表示） */
function comboIds(r: WinResult, open: boolean): string[] {
  const p = parts(r)
  const only = (allowed: string[]) => p.ids.every((x) => allowed.includes(x))
  const out: string[] = []
  if (p.has('riichi') && r.han === 2 && only(['riichi', 'pinfu', 'tanyao']) && (p.ids.length === 2 || (p.ids.length === 1 && p.dora === 1))) out.push('MJ-06-011')
  if (p.has('riichi') && r.han === 3 && only(['riichi', 'pinfu', 'tanyao']) && ((p.has('pinfu') && p.has('tanyao') && p.dora === 0) || (p.ids.length === 2 && p.dora === 1))) out.push('MJ-06-012')
  if (r.han === 4 && ((only(['riichi', 'tsumo']) && p.ids.length === 2 && p.dora === 2) || (only(['riichi', 'pinfu', 'tanyao']) && p.ids.length === 3 && p.dora === 1))) out.push('MJ-06-013')
  if (r.han === 5 && only(['riichi', 'pinfu', 'tsumo', 'tanyao']) && p.ids.length === 4 && p.dora === 1) out.push('MJ-06-014')
  if ((r.han === 3 && only(['yakuhai']) && p.count('yakuhai') === 1 && p.dora === 2) || (open && r.han === 4 && only(['tanyao']) && p.dora === 3)) out.push('MJ-06-015')
  if (open && ((p.has('honitsu') && p.has('yakuhai') && p.dora === 2 && only(['honitsu', 'yakuhai'])) || (p.has('honitsu') && p.has('toitoi') && p.has('yakuhai')))) out.push('MJ-06-016')
  if (p.has('chiitoitsu') && p.dora === 2 && r.han === (p.has('riichi') ? 5 : 4)) out.push('MJ-06-017')
  if (r.yakuman) out.push('MJ-06-018')
  return out
}

/** 役の種類から一覧の ID（06-001〜008） */
function yakuIds(r: WinResult, open: boolean): string[] {
  const p = parts(r)
  const out: string[] = []
  if (p.ids.some((x) => ONE.includes(x))) out.push('MJ-06-001')
  if (p.ids.some((x) => TWO.includes(x))) out.push('MJ-06-002')
  if (p.ids.some((x) => THREE_OPEN1.includes(x))) out.push('MJ-06-003')
  if (p.has('junchan')) out.push('MJ-06-004')
  if (p.has('honitsu') || p.has('chinitsu')) out.push('MJ-06-005')
  if (p.has('ryanpeikou')) out.push('MJ-06-006')
  if (p.has('shousangen')) out.push('MJ-06-007')
  if (p.has('honroutou')) out.push('MJ-06-008')
  if (p.ids.some((x) => SITU.has(x))) out.push('MJ-06-009')
  if (p.dora > 0 || r.ura > 0) out.push('MJ-06-010')
  void open
  return out
}

const yakuLine = (e: Eval) =>
  `${e.label}：${e.r.yaku.map((y) => `${y.name}${y.yakuman ? '' : y.han}`).join('・')}${e.r.dora + e.r.aka ? `・ドラ${e.r.dora + e.r.aka}` : ''} → ${e.r.yakuman ? e.r.limit : `${e.r.han}翻${e.r.fu}符${e.r.limit ? ` ${e.r.limit}` : ''}`} ${e.points}点`

// MJ-06-001〜018 / MJ-07-001 / 003：テンパイ時の手役・打点
const tenpaiYakuRule: CoachRule = {
  id: 'yaku.tenpai',
  category: '手役・打点',
  difficulty: 2,
  importance: 3,
  timings: ['discard', 'tenpai', 'manual'],
  condition: '自分の手がテンパイしたとき、待ちごとに成立する役・翻・符・点数（ダマ・リーチ・ツモ）を示す',
  exceptions: '一発・海底・裏ドラなど、和了の時点で決まるものは含めない（未確定として区別）',
  cooldown: 2,
  catalogIds: ['MJ-06-001', 'MJ-06-002', 'MJ-06-003', 'MJ-06-004', 'MJ-06-005', 'MJ-06-006', 'MJ-06-007', 'MJ-06-008', 'MJ-06-009', 'MJ-06-010', 'MJ-06-011', 'MJ-06-012', 'MJ-06-013', 'MJ-06-014', 'MJ-06-015', 'MJ-06-016', 'MJ-06-017', 'MJ-06-018', 'MJ-07-001'],
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c || shantenDetail(c.slice(), v.myMeldCount).best !== 0) return null
    const closedKinds: Kind[] = []
    c.forEach((n, k) => { for (let i = 0; i < n; i++) closedKinds.push(k) })
    const waits = waitingKinds(c.slice(), v.myMeldCount)
    const open = !v.closed
    const canRiichi = v.closed && !v.myRiichi
    const evals: Eval[] = []
    const lines: CoachLine[] = []
    const ids = new Set<string>()
    let pinfuWaits: Kind[] = []
    let yakulessDora = false
    for (const w of waits) {
      const mkE = (label: string, tsumo: boolean, riichi: boolean): Eval | null => {
        const r = evaluateWin(winInputFor(v, tsumo ? [...closedKinds, w] : closedKinds, w, tsumo, riichi))
        if (!r) return null
        return { label: `${kindText(w)} ${label}`, r, tsumo, points: calcPayment(r.base, v.isDealer, tsumo, 0).total }
      }
      const dama = mkE(v.myRiichi ? 'ロン' : 'ダマでロン', false, v.myRiichi)
      const tsumo = mkE(v.myRiichi ? 'ツモ' : 'ダマでツモ', true, v.myRiichi)
      const rRon = canRiichi ? mkE('リーチしてロン', false, true) : null
      const rTsumo = canRiichi ? mkE('リーチしてツモ', true, true) : null
      for (const e of [dama, tsumo, rRon, rTsumo]) if (e) evals.push(e)
      if (dama?.r.yaku.some((y) => y.id === 'pinfu') || rRon?.r.yaku.some((y) => y.id === 'pinfu')) pinfuWaits.push(w)
      if (!dama && !tsumo) {
        const ws = winInputFor(v, closedKinds, w, false)
        if (ws.doraKinds.some((d) => closedKinds.includes(d)) || v.myAka > 0) yakulessDora = true
      }
    }
    if (evals.length === 0) {
      // 役がない待ちだけ：ドラがあっても和了れない
      const doraN = closedKinds.filter((k) => v.doraKinds.includes(k)).length + v.myMelds.flatMap((m) => m.kinds).filter((k) => v.doraKinds.includes(k)).length + v.myAka
      return mk(this, {
        title: '役のないテンパイ',
        importance: 4,
        reason: rule(`待ち ${waits.map(kindText).join('・')} は、どれも役がありません。`),
        explain: [rule(`ドラが${doraN}枚あっても、ドラは役ではないので和了れません。`), rule(v.closed ? 'リーチをかけるか、ツモ和了（門前清自摸和）なら和了れます。' : '鳴いている手なので、このままでは和了れません。役のつく形に組み替えます。')],
        dedupeKey: `yaku.none:${waits.join(',')}`,
        catalogIds: ['MJ-06-010'],
      })
    }
    for (const e of evals) {
      yakuIds(e.r, open).forEach((x) => ids.add(x))
      comboIds(e.r, open).forEach((x) => ids.add(x))
    }
    // 待ちごとに：ダマのロン → リーチのロン → ツモ の順で並べる（最大8行）
    const ORDER = ['ダマでロン', 'ロン', 'リーチしてロン', 'ダマでツモ', 'ツモ', 'リーチしてツモ']
    const rank = (e: Eval) => ORDER.findIndex((o) => e.label.endsWith(' ' + o))
    for (const e of [...evals].sort((a, b) => rank(a) - rank(b))) {
      lines.push(rule(yakuLine(e)))
      if (lines.length >= 8) break
    }
    pinfuWaits = [...new Set(pinfuWaits)]
    if (pinfuWaits.length) lines.push(rule(`平和がつく待ち：${pinfuWaits.map(kindText).join('・')}（門前・4つの順子・役牌でない雀頭・両面待ち。和了牌ごとに判定）`))
    if (pinfuWaits.length) ids.add('MJ-07-001')
    const caution: CoachLine[] = [heur('点数は今見えている情報での計算です。一発・海底・嶺上・裏ドラなど、和了の瞬間に決まる役は含めていません。')]
    if (yakulessDora) {
      ids.add('MJ-06-010')
      caution.unshift(rule('ドラはあっても、役がない待ちでは和了れません（ドラは役ではありません）。'))
    }
    if (canRiichi) caution.push(rule('リーチは1000点を供託し、門前でのみかけられます。'))
    const combos = [...ids].filter((x) => x >= 'MJ-06-011' && x <= 'MJ-06-017')
    const best = [...evals].sort((a, b) => b.points - a.points)[0]
    return mk(this, {
      title: `テンパイの打点：最高${best.points}点`,
      reason: calc(`待ちは ${waits.map(kindText).join('・')}。成立する役と点数を、対局と同じ役判定で計算しました。`),
      explain: lines,
      numbers: combos.length ? [rule(`一覧の打点の目安（${combos.join(', ')}）と同じ組み合わせです。翻数・点数は上の計算どおりです。`)] : [],
      caution,
      dedupeKey: `yaku.tenpai:${waits.join(',')}:${v.myRiichi}`,
      catalogIds: [...ids],
    })
  },
}

// MJ-07-003 / 004 / 005：七対子の形
const chiitoiShapeRule: CoachRule = {
  id: 'yaku.chiitoiShape',
  category: '七対子・対々和',
  difficulty: 1,
  importance: 2,
  timings: ['draw', 'discard', 'manual'],
  condition: '門前で対子が4組以上あるとき（4枚使いの牌があるとき・七対子のテンパイを取れるとき）',
  exceptions: '副露している手は対象外',
  cooldown: 4,
  catalogIds: ['MJ-07-003', 'MJ-07-004', 'MJ-07-005'],
  detect(ctx) {
    const v = ctx.view
    if (v.myMeldCount > 0 || v.myRiichi) return null
    const c = new Array(34).fill(0)
    for (const k of v.handKinds) c[k]++
    const pairs = c.filter((n) => n >= 2).length
    if (pairs < 4) return null
    const ids = ['MJ-07-004']
    const explain: CoachLine[] = [calc(`対子（同じ牌2枚以上）が${pairs}種類あります。七対子は異なる7種類の対子が必要です。`)]
    const quads = c.map((n, k) => (n === 4 ? k : -1)).filter((k) => k >= 0)
    if (quads.length) {
      ids.push('MJ-07-003')
      explain.push(rule(`${quads.map(kindText).join('・')}は4枚ありますが、七対子では同じ牌4枚を2つの対子として数えられません。`))
    }
    const det = shantenDetail(c.slice(), 0)
    explain.push(calc(`七対子 ${det.chiitoi}シャンテン（通常の形 ${det.normal}シャンテン）`))
    if (v.handKinds.length === 14 && det.chiitoi <= 1) {
      // どの1枚を残して単騎にするか
      const singles = c.map((n, k) => (n === 1 ? k : -1)).filter((k) => k >= 0)
      if (singles.length >= 2) {
        ids.push('MJ-07-005')
        explain.push(calc(`単騎の候補：${singles.map((k) => `${kindText(k)}（残り${Math.max(0, 4 - c[k] - v.visibleOutside[k])}枚${v.doraKinds.includes(k) ? '・ドラ' : ''}）`).join('・')}`))
        explain.push(heur('七対子の単騎は、残り枚数・ドラ・安全牌として持てるか・他家から出やすいか（字牌・端牌・1枚切れの牌など）で選びます。'))
      }
    }
    return mk(this, {
      title: '七対子の形',
      reason: calc(`対子が${pairs}種類あります。`),
      explain,
      highlights: [{ role: 'shape', where: 'hand', kinds: c.map((n, k) => (n >= 2 ? k : -1)).filter((k) => k >= 0) }],
      dedupeKey: `yaku.chiitoiShape:${pairs}:${quads.join(',')}:${v.handKinds.length}`,
      catalogIds: ids,
    })
  },
}

export const YAKU_RULES: CoachRule[] = [tenpaiYakuRule, chiitoiShapeRule]
