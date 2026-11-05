// 局面の振り返り：スクショなどから読み取った手牌を分析して、最善の切り方と理由を出す
// 計算は、定石クイズと同じエンジン（受け入れ枚数・シャンテン数・点数）を使う。

import { shanten, shantenDetail, ukeire, waitingKinds } from '../engine/shanten'
import { doraFromIndicator, kindLabel, kindsToCounts, numOf, type Kind } from '../engine/tiles'
import { analyzeDiscards, analyzeScore, bestEfficiency, visibleOf, type DiscardRow } from '../quiz/analyze'
import { PATTERN_BY_ID } from '../quiz/patterns'
import type { Meld } from '../quiz/types'
import { shantenText, type QTile } from '../quiz/util'

export interface PositionInput {
  /** 手牌（副露は含まない）。14枚相当なら最後の1枚がツモ牌 */
  hand: QTile[]
  melds: Meld[]
  /** ドラ表示牌の種類 */
  doraIndicators: Kind[]
  /** 場風 0=東 1=南 */
  rw: 0 | 1
  /** 自風 0=東（親） 1=南 2=西 3=北 */
  sw: 0 | 1 | 2 | 3
  /** 実際に切った牌（手牌の何番目か） */
  played?: number | null
}

export interface WaitPoint {
  kind: Kind
  remaining: number
  /** リーチしてロンしたときの点数の表示（役がなければ null） */
  riichi: string | null
  /** リーチなしでロンしたときの点数（役がなければ null） */
  dama: string | null
}

export type Verdict = '最善' | '良い' | 'もう一歩' | '要注意'

export interface PositionAnalysis {
  ok: boolean
  /** 分析できないときの理由 */
  error?: string
  /** 切る前（14枚）か、切ったあと（13枚）か */
  mode: 'discard' | 'wait'
  rows: DiscardRow[]
  best: Kind[]
  /** 13枚のときのシャンテン数と有効牌 */
  now?: { shanten: number; total: number; tiles: { kind: Kind; remaining: number }[] }
  /** おすすめの牌を切ったあと、テンパイならその待ち */
  waits: WaitPoint[]
  /** 解説（1行ずつ） */
  lines: string[]
  /** 関係する「覚える型」（定石クイズ） */
  patterns: string[]
  verdict?: { label: Verdict; lines: string[] }
}

const SUIT = 'mps'
const HONOR = '東南西北白發中'

/** 牌の並びを、エンジンが読める文字列にする（赤5は 0） */
export function tilesToString(tiles: QTile[]): string {
  return tiles
    .map((t) => {
      if (t.kind >= 27) return HONOR[t.kind - 27]
      return `${t.red ? 0 : numOf(t.kind)}${SUIT[Math.floor(t.kind / 9)]}`
    })
    .join('')
}

function meldTiles(melds: Meld[]): number {
  return melds.length * 3
}

/** 入力の確認（枚数・同じ牌が5枚以上ないか） */
export function validate(p: PositionInput): string | null {
  const n = p.hand.length + meldTiles(p.melds)
  if (n !== 14 && n !== 13) return `手牌と副露をあわせて13枚か14枚にしてください（いま${n}枚）`
  if (p.hand.length === 0) return '手牌がありません'
  const all: Kind[] = [...p.hand.map((t) => t.kind), ...p.doraIndicators]
  for (const m of p.melds) {
    const ks = parseMeld(m)
    all.push(...ks)
  }
  const c = kindsToCounts(all)
  const over = c.findIndex((x) => x > 4)
  if (over >= 0) return `${kindLabel(over)}が5枚以上あります。読み取りを確認してください`
  return null
}

function parseMeld(m: Meld): Kind[] {
  // Meld.k は '345m' のような文字列
  const out: Kind[] = []
  let digits = ''
  for (const ch of m.k) {
    if (ch >= '0' && ch <= '9') digits += ch
    else if (SUIT.includes(ch)) {
      for (const d of digits) out.push(SUIT.indexOf(ch) * 9 + (d === '0' ? 5 : Number(d)) - 1)
      digits = ''
    } else if (HONOR.includes(ch)) out.push(27 + HONOR.indexOf(ch))
  }
  return out
}

/** その牌が、手牌の中でどんな役割か（初心者向けの説明と、関係する型） */
export function roleOf(counts: number[], k: Kind, yakuhai: Set<Kind>): { text: string; pattern: string | null } {
  const name = kindLabel(k)
  if (k >= 27) {
    if (counts[k] === 1) {
      return yakuhai.has(k)
        ? { text: `${name}は役牌ですが、1枚だけで孤立しています。`, pattern: 'A7' }
        : { text: `${name}は役牌ではない字牌で、1枚だけ孤立しています。もう2枚引かないと使えない牌です。`, pattern: 'A1' }
    }
    if (counts[k] === 2) return { text: `${name}の対子を崩す形です。`, pattern: yakuhai.has(k) ? 'A7' : null }
    return { text: `${name}の刻子から1枚外す形です。`, pattern: null }
  }
  const n = numOf(k)
  const at = (d: number) => {
    const m = n + d
    return m >= 1 && m <= 9 ? counts[k + d] : 0
  }
  const near1 = at(-1) + at(1)
  const near2 = at(-2) + at(2)
  if (counts[k] === 1 && near1 === 0 && near2 === 0) {
    if (n === 1 || n === 9) return { text: `${name}は、となりの牌がない端の孤立牌です。使い道がいちばん少ない牌です。`, pattern: 'A2' }
    return { text: `${name}は、となりの牌がない孤立牌です。`, pattern: 'A2' }
  }
  if (counts[k] === 1 && near1 === 0 && near2 > 0) {
    return { text: `${name}は、1つ空けたとなりの牌とカンチャン（愚形）を作っています。受け入れが少ない形なので外します。`, pattern: 'A3' }
  }
  if (counts[k] === 1 && ((n === 1 && at(1) > 0 && at(2) === 0) || (n === 9 && at(-1) > 0 && at(-2) === 0))) {
    return { text: `${name}は、端によったペンチャン（愚形）の1枚です。受け入れが少ない形なので外します。`, pattern: 'A3' }
  }
  if (counts[k] === 2 && near1 + near2 === 0) return { text: `${name}の対子を1枚崩す形です。`, pattern: 'A6' }
  if (counts[k] >= 2 && near1 > 0) return { text: `${name}は、順子とくっついた余りの牌です（複合形）。`, pattern: 'A5' }
  return { text: `${name}を切っても、ほかの形が残ります。`, pattern: null }
}

function yakuhaiOf(rw: number, sw: number): Set<Kind> {
  return new Set([31, 32, 33, 27 + rw, 27 + sw])
}

/** テンパイしている13枚（副露分を除く）の、待ちごとの点数 */
function waitPoints(hand13: QTile[], p: PositionInput, visible: number[]): WaitPoint[] {
  const counts = kindsToCounts(hand13.map((t) => t.kind))
  const kinds = waitingKinds(counts, p.melds.length)
  const closedStr = tilesToString(hand13)
  const dora = p.doraIndicators.map((k) => (k >= 27 ? HONOR[k - 27] : `${numOf(k)}${SUIT[Math.floor(k / 9)]}`)).join('')
  const aka = hand13.filter((t) => t.red).length
  const open = p.melds.some((m) => m.t !== 'ankan')
  return kinds.map((k) => {
    const winTile = k >= 27 ? HONOR[k - 27] : `${numOf(k)}${SUIT[Math.floor(k / 9)]}`
    const base = { closed: closedStr + winTile, melds: p.melds, winTile, dora, aka, sw: p.sw, rw: p.rw }
    const riichi = open ? null : analyzeScore({ win: { ...base, riichi: true }, ask: 'point' })
    const dama = analyzeScore({ win: { ...base, riichi: false }, ask: 'point' })
    return {
      kind: k,
      remaining: Math.max(0, 4 - counts[k] - visible[k]),
      riichi: riichi ? riichi.pointLabel : null,
      dama: dama ? dama.pointLabel : null,
    }
  })
}

/** 局面を分析する */
export function analyzePosition(p: PositionInput): PositionAnalysis {
  const err = validate(p)
  const empty: PositionAnalysis = { ok: false, mode: 'discard', rows: [], best: [], waits: [], lines: [], patterns: [] }
  if (err) return { ...empty, error: err }
  const doraStr = p.doraIndicators.map((k) => (k >= 27 ? HONOR[k - 27] : `${numOf(k)}${SUIT[Math.floor(k / 9)]}`)).join('')
  const handStr = tilesToString(p.hand)
  const sit = { dora: doraStr }
  const visible = visibleOf(sit, p.melds)
  const yakuhai = yakuhaiOf(p.rw, p.sw)
  const doras = new Set(p.doraIndicators.map(doraFromIndicator))
  const counts = kindsToCounts(p.hand.map((t) => t.kind))
  const lines: string[] = []
  const patterns: string[] = []

  // ---- 13枚（切ったあと・ツモ前）：今のシャンテン数と有効牌だけ
  if ((p.hand.length + meldTiles(p.melds)) % 3 === 1) {
    const uk = ukeire(counts, p.melds.length, visible, shanten(counts, p.melds.length))
    lines.push(`この手は ${shantenText(uk.shanten)}。引くと進む牌は ${uk.tiles.length}種 ${uk.total}枚です。`)
    const waits = uk.shanten === 0 ? waitPoints(p.hand, p, visible) : []
    if (uk.shanten === 0) describeWaits(waits, lines, p.melds.length > 0)
    return { ok: true, mode: 'wait', rows: [], best: [], now: { shanten: uk.shanten, total: uk.total, tiles: uk.tiles }, waits, lines, patterns }
  }

  // ---- 14枚：何を切るか
  const rows = analyzeDiscards({ hand: handStr, melds: p.melds, sit })
  const best = bestEfficiency(rows)
  const top = rows[0]
  const bestNames = best.map(kindLabel).join('・')
  if (top.shanten === -1) {
    lines.push('この手は、すでに和了の形です。役があれば、ツモで和了れます。')
  }
  lines.push(
    top.shanten === 0
      ? `${bestNames}を切ると、テンパイです（待ち ${top.tiles.length}種 ${top.total}枚）。`
      : `おすすめは ${bestNames}を切ること。${shantenText(top.shanten)}で、引くと進む牌が ${top.tiles.length}種 ${top.total}枚 になります。`,
  )
  if (best.length > 1) lines.push(`${bestNames}は、どれを切っても受け入れの枚数が同じです。`)
  const second = rows.find((r) => !best.includes(r.kind))
  if (second) {
    if (second.shanten > top.shanten) {
      lines.push(`ほかの牌を切ると、${shantenText(second.shanten)}に戻ってしまいます。`)
    } else {
      lines.push(`次に良いのは ${kindLabel(second.kind)}（${second.total}枚）で、${top.total - second.total}枚少なくなります。`)
    }
  }
  // 七対子のほうが近いとき
  const det = shantenDetail(counts, p.melds.length)
  if (p.melds.length === 0 && det.chiitoi < det.normal) {
    lines.push('この手は、普通の形より七対子のほうが和了に近い形です。')
    patterns.push('A8')
  }
  // 理由（おすすめの牌の役割）
  const role = roleOf(counts, best[0], yakuhai)
  lines.push(role.text)
  if (role.pattern) patterns.push(role.pattern)
  if (best.some((k) => doras.has(k))) lines.push('ドラですが、受け入れを優先すると、この牌を切るのが一番早い形です。')

  // テンパイなら、待ちと点数
  let waits: WaitPoint[] = []
  if (top.shanten === 0) {
    const idx = p.hand.findIndex((t) => t.kind === best[0])
    const hand13 = p.hand.filter((_, i) => i !== idx)
    waits = waitPoints(hand13, p, visible)
    describeWaits(waits, lines, p.melds.length > 0)
    const tenpaiRows = rows.filter((r) => r.shanten === 0)
    if (tenpaiRows.length > 1) patterns.push('A9')
  }

  // 実際に切った牌の評価
  let verdict: PositionAnalysis['verdict']
  if (p.played !== null && p.played !== undefined && p.hand[p.played]) {
    const k = p.hand[p.played].kind
    const row = rows.find((r) => r.kind === k)!
    const vl: string[] = []
    let label: Verdict
    if (best.includes(k)) {
      label = '最善'
      vl.push(`${kindLabel(k)}を切ったのは最善です。`)
    } else if (row.shanten > top.shanten) {
      label = '要注意'
      vl.push(`${kindLabel(k)}を切ると、${shantenText(top.shanten)}から${shantenText(row.shanten)}に戻ってしまいました。`)
    } else {
      const loss = top.total > 0 ? (top.total - row.total) / top.total : 0
      label = loss <= 0.1 ? '良い' : loss <= 0.3 ? 'もう一歩' : '要注意'
      vl.push(`${kindLabel(k)}を切ると、引くと進む牌は ${row.total}枚。最善の ${bestNames}（${top.total}枚）より ${top.total - row.total}枚少なくなりました。`)
    }
    if (label !== '最善') {
      const r = roleOf(counts, k, yakuhai)
      vl.push(r.text)
      if (doras.has(k)) vl.push('ドラを切っています。打点も下がります。')
      if (p.hand[p.played].red) vl.push('赤ドラを切っています。打点も下がります。')
    }
    verdict = { label, lines: vl }
  }
  return { ok: true, mode: 'discard', rows, best, waits, lines, patterns: Array.from(new Set(patterns)).filter((id) => PATTERN_BY_ID[id]), verdict }
}

function describeWaits(waits: WaitPoint[], lines: string[], open: boolean) {
  if (waits.length === 0) return
  const list = waits.map((w) => `${kindLabel(w.kind)}（残り${w.remaining}枚）`).join('・')
  lines.push(`待ちは ${list}。`)
  const noDama = waits.every((w) => !w.dama)
  if (noDama && !open) lines.push('このままでは役がないので、ロンするにはリーチが必要です（ツモなら門前ツモで和了れます）。')
  else if (noDama && open) lines.push('⚠ 鳴いていて役がないので、この形では和了れません。')
  const ex = waits.find((w) => w.riichi || w.dama)
  if (ex) {
    const parts: string[] = []
    if (ex.dama) parts.push(`ダマでロン ${ex.dama}`)
    if (ex.riichi) parts.push(`リーチしてロン ${ex.riichi}`)
    lines.push(`点数の目安（${kindLabel(ex.kind)}で和了ったとき・裏ドラなし）：${parts.join('、')}。`)
  }
}

/** 振り返りに使う、ほかの切り方の短い一覧 */
export function rowText(r: DiscardRow): string {
  return `${kindLabel(r.kind)}：${shantenText(r.shanten)}・${r.shanten === 0 ? '待ち' : '有効牌'}${r.total}枚`
}
