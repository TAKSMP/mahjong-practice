// 手牌の形の分析（コーチ専用。対局エンジンのシャンテン計算を再利用する）
// ここの関数は「種類ごとの枚数（counts）」だけを扱う純粋な計算で、局面の情報には触れない。

import { shanten, shantenDetail, waitingKinds } from '../engine/shanten'
import { isHonor, numOf, suitOf, type Kind } from '../engine/tiles'

const SUIT_JP = ['萬', '筒', '索']
const HONOR_JP = ['東', '南', '西', '北', '白', '發', '中']

/** 解説に使う短い牌の名前。例: 2萬 / 東 */
export function kindText(k: Kind): string {
  if (isHonor(k)) return HONOR_JP[k - 27]
  return `${numOf(k)}${SUIT_JP[suitOf(k)]}`
}
/** 例: 1・3・5萬（同じ色の数牌はまとめて書く） */
export function kindsText(kinds: Kind[]): string {
  const sorted = [...kinds].sort((a, b) => a - b)
  const parts: string[] = []
  let i = 0
  while (i < sorted.length) {
    const k = sorted[i]
    if (isHonor(k)) {
      parts.push(HONOR_JP[k - 27])
      i++
      continue
    }
    const suit = suitOf(k)
    const nums: number[] = []
    while (i < sorted.length && !isHonor(sorted[i]) && suitOf(sorted[i]) === suit) nums.push(numOf(sorted[i++]))
    parts.push(`${nums.join('・')}${SUIT_JP[suit]}`)
  }
  return parts.join('、')
}

export const countsOf = (kinds: Kind[]): number[] => {
  const c = new Array(34).fill(0)
  for (const k of kinds) c[k]++
  return c
}

// ---------- ブロック分解 ----------
export type BlockType = 'shuntsu' | 'koutsu' | 'pair' | 'ryanmen' | 'penchan' | 'kanchan' | 'single'
export interface Block {
  type: BlockType
  kinds: Kind[]
}
export interface Decomposition {
  blocks: Block[]
  mentsu: number
  /** 雀頭以外の搭子（対子を含む） */
  taatsu: number
  head: boolean
  shanten: number
}

function taatsuType(a: Kind, b: Kind): BlockType {
  if (b - a === 2) return 'kanchan'
  const n = numOf(a)
  return n === 1 || n === 8 ? 'penchan' : 'ryanmen'
}

/**
 * 一般形のブロック分解。シャンテン数が最小になる分解をすべて（上限つきで）返す。
 * 返す分解のシャンテン数は engine の shanten と一致する（テストで確認）。
 */
export function decompose(counts: number[], meldCount = 0, limit = 40): Decomposition[] {
  const c = counts.slice()
  const out: Decomposition[] = []
  let best = 99
  const cur: Block[] = []
  const finish = () => {
    let m = meldCount
    let t = 0
    let pairs = 0
    for (const b of cur) {
      if (b.type === 'shuntsu' || b.type === 'koutsu') m++
      else if (b.type === 'pair') pairs++
      else if (b.type !== 'single') t++
    }
    const head = pairs > 0
    const taatsu = t + Math.max(0, pairs - 1)
    const mm = Math.min(m, 4)
    const v = 2 * mm + Math.min(taatsu, Math.max(0, 4 - mm)) + (head ? 1 : 0)
    const sh = 8 - v
    if (sh < best) {
      best = sh
      out.length = 0
    }
    if (sh === best && out.length < limit) out.push({ blocks: cur.map((b) => ({ type: b.type, kinds: b.kinds.slice() })), mentsu: m, taatsu, head, shanten: sh })
  }
  const rec = (i: number) => {
    while (i < 34 && c[i] === 0) i++
    if (i >= 34) return finish()
    const honor = i >= 27
    const n = honor ? 0 : numOf(i)
    if (c[i] >= 3) {
      c[i] -= 3
      cur.push({ type: 'koutsu', kinds: [i, i, i] })
      rec(i)
      cur.pop()
      c[i] += 3
    }
    if (!honor && n <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--, c[i + 1]--, c[i + 2]--
      cur.push({ type: 'shuntsu', kinds: [i, i + 1, i + 2] })
      rec(i)
      cur.pop()
      c[i]++, c[i + 1]++, c[i + 2]++
    }
    if (c[i] >= 2) {
      c[i] -= 2
      cur.push({ type: 'pair', kinds: [i, i] })
      rec(i)
      cur.pop()
      c[i] += 2
    }
    if (!honor && n <= 8 && c[i + 1] > 0) {
      c[i]--, c[i + 1]--
      cur.push({ type: taatsuType(i, i + 1), kinds: [i, i + 1] })
      rec(i)
      cur.pop()
      c[i]++, c[i + 1]++
    }
    if (!honor && n <= 7 && c[i + 2] > 0) {
      c[i]--, c[i + 2]--
      cur.push({ type: 'kanchan', kinds: [i, i + 2] })
      rec(i)
      cur.pop()
      c[i]++, c[i + 2]++
    }
    c[i]--
    cur.push({ type: 'single', kinds: [i] })
    rec(i)
    cur.pop()
    c[i]++
  }
  rec(0)
  return out
}

// ---------- 受け入れ ----------
export interface Accept {
  kind: Kind
  /** 自分から見えていない残り枚数 */
  left: number
}

/** 13枚（副露分を除く）の手で、シャンテン数を進める牌（通常手・七対子・国士のうち最小のシャンテン数で数える） */
export function acceptOf(counts: number[], meldCount: number, visibleOutside: number[]): { shanten: number; tiles: Accept[]; total: number } {
  const cur = shanten(counts, meldCount)
  const tiles: Accept[] = []
  let total = 0
  for (let k = 0; k < 34; k++) {
    if (counts[k] >= 4) continue
    counts[k]++
    const s = shanten(counts, meldCount)
    counts[k]--
    if (s < cur) {
      const left = Math.max(0, 4 - counts[k] - visibleOutside[k])
      tiles.push({ kind: k, left })
      total += left
    }
  }
  return { shanten: cur, tiles, total }
}

// ---------- 何切る ----------
export interface DiscardOption {
  kind: Kind
  shanten: number
  accept: Accept[]
  acceptTotal: number
  /** 一向聴になる打牌のとき：受け入れのうち、引いたあと両面以上（待ち2種類以上）のテンパイを取れる枚数 */
  goodShapeTotal: number | null
  /** テンパイになる打牌のとき：待ち */
  waits: Accept[] | null
  /** 待ちに自分の捨て牌がある（ルール上ロンできない） */
  furiten: boolean
  /** 切る牌がドラか */
  isDora: boolean
}

/** 14枚から1枚切るときの各候補（同じ種類は1つにまとめる）。良い順に並べる */
export function discardOptions(
  counts14: number[],
  meldCount: number,
  visibleOutside: number[],
  ownDiscardKinds: Set<Kind>,
  doraKinds: Kind[],
  opts: { goodShapeTop?: number } = {},
): DiscardOption[] {
  const res: DiscardOption[] = []
  for (let k = 0; k < 34; k++) {
    if (counts14[k] === 0) continue
    counts14[k]--
    const a = acceptOf(counts14, meldCount, visibleOutside)
    let waits: Accept[] | null = null
    let furiten = false
    if (a.shanten === 0) {
      waits = waitingKinds(counts14, meldCount).map((w) => ({ kind: w, left: Math.max(0, 4 - counts14[w] - visibleOutside[w]) }))
      furiten = waits.some((w) => ownDiscardKinds.has(w.kind)) || waits.some((w) => w.kind === k)
    }
    res.push({ kind: k, shanten: a.shanten, accept: a.tiles, acceptTotal: a.total, goodShapeTotal: null, waits, furiten, isDora: doraKinds.includes(k) })
    counts14[k]++
  }
  res.sort((x, y) => x.shanten - y.shanten || y.acceptTotal - x.acceptTotal || x.kind - y.kind)
  // 一向聴の候補は「良形テンパイになる枚数」も数える（上位だけ。重い計算なので）
  const top = opts.goodShapeTop ?? 4
  const minSh = res.length ? res[0].shanten : 9
  let n = 0
  for (const o of res) {
    if (o.shanten !== 1 || minSh !== 1 || n >= top) continue
    n++
    counts14[o.kind]--
    o.goodShapeTotal = goodShapeTotal(counts14, meldCount, visibleOutside, o.accept)
    counts14[o.kind]++
  }
  return res
}

/** 一向聴（13枚）から、引いた牌ごとに一番待ちの広いテンパイを取ったとき、待ちが2種類以上になる枚数の合計 */
export function goodShapeTotal(counts13: number[], meldCount: number, _visibleOutside: number[], accept: Accept[]): number {
  let total = 0
  for (const a of accept) {
    if (a.left <= 0) continue
    counts13[a.kind]++
    let bestKinds = 0
    for (let d = 0; d < 34; d++) {
      if (counts13[d] === 0) continue
      counts13[d]--
      if (shanten(counts13, meldCount) === 0) {
        const w = waitingKinds(counts13, meldCount)
        if (w.length > bestKinds) bestKinds = w.length
      }
      counts13[d]++
    }
    counts13[a.kind]--
    if (bestKinds >= 2) total += a.left
  }
  return total
}

// ---------- 孤立牌 ----------
/** どの牌ともブロックを作れない牌（同じ色の前後2つ以内に牌がなく、1枚だけ） */
export function isolatedKinds(counts: number[]): Kind[] {
  const out: Kind[] = []
  for (let k = 0; k < 34; k++) {
    if (counts[k] !== 1) continue
    if (isHonor(k)) {
      out.push(k)
      continue
    }
    const s = suitOf(k)
    let near = false
    for (let d = -2; d <= 2; d++) {
      if (d === 0) continue
      const j = k + d
      if (j < 0 || j >= 27 || suitOf(j) !== s) continue
      if (counts[j] > 0) near = true
    }
    if (!near) out.push(k)
  }
  return out
}

/** 孤立牌が「くっついてターツになる」牌の種類と残り枚数（対子になる同じ牌を含む） */
export function isolatedPotential(k: Kind, counts: number[], visibleOutside: number[]): { kinds: Kind[]; total: number } {
  const kinds: Kind[] = []
  let total = 0
  const add = (j: Kind) => {
    const left = Math.max(0, 4 - counts[j] - visibleOutside[j])
    kinds.push(j)
    total += left
  }
  add(k)
  if (!isHonor(k)) {
    for (let d = -2; d <= 2; d++) {
      if (d === 0) continue
      const j = k + d
      if (j < 0 || j >= 27 || suitOf(j) !== suitOf(k)) continue
      add(j)
    }
  }
  return { kinds, total }
}

// ---------- 複合形 ----------
export type ShapeName = 'リャンカン形' | '中ぶくれ形' | '四連形' | '亜両面' | '両面対子' | '嵌張対子' | '辺張対子' | '2対子形' | '面子＋搭子の複合形' | '5枚連続形' | '7枚連続形' | '暗刻の複合形'
export interface Shape {
  name: ShapeName
  /** 形を作っている牌の種類（重複あり） */
  kinds: Kind[]
  /** この形の周りで、実際にシャンテン数を進める牌 */
  accept: Accept[]
}

interface ShapePattern {
  name: ShapeName
  pattern: number[]
  /** 理論上の受け入れ（開始位置からのずれ）。すべてが実際の受け入れに入っているときだけ「機能している」とみなす */
  need: number[]
}
const PATTERNS: ShapePattern[] = [
  { name: 'リャンカン形', pattern: [1, 0, 1, 0, 1], need: [1, 3] },
  { name: '中ぶくれ形', pattern: [1, 2, 1], need: [] },
  { name: '四連形', pattern: [1, 1, 1, 1], need: [] },
  { name: '亜両面', pattern: [1, 0, 1, 1], need: [1] },
  { name: '亜両面', pattern: [1, 1, 0, 1], need: [2] },
  { name: '両面対子', pattern: [2, 1], need: [0] },
  { name: '両面対子', pattern: [1, 2], need: [1] },
  { name: '嵌張対子', pattern: [2, 0, 1], need: [0, 1] },
  { name: '嵌張対子', pattern: [1, 0, 2], need: [1, 2] },
  { name: '2対子形', pattern: [2, 2], need: [] },
  { name: '面子＋搭子の複合形', pattern: [1, 2, 1, 1], need: [] },
  { name: '面子＋搭子の複合形', pattern: [1, 1, 2, 1], need: [] },
  { name: '5枚連続形', pattern: [1, 1, 1, 1, 1], need: [] },
  { name: '7枚連続形', pattern: [1, 1, 1, 1, 1, 1, 1], need: [] },
  { name: '暗刻の複合形', pattern: [3, 1], need: [] },
  { name: '暗刻の複合形', pattern: [1, 3], need: [] },
  { name: '暗刻の複合形', pattern: [3, 0, 1], need: [] },
  { name: '暗刻の複合形', pattern: [1, 0, 3], need: [] },
]

/**
 * 13枚（シャンテン数を数えるときの手）にある複合形を探す。
 * 形の前後2つ以内に同じ色の牌がない「独立した形」で、かつ理論上の受け入れが
 * 手全体の計算でも本当にシャンテン数を進めるときだけ返す（他の面子との組み合わせで形が崩れていないか確認する）。
 */
export function findShapes(counts13: number[], meldCount: number, visibleOutside: number[]): Shape[] {
  const acc = acceptOf(counts13, meldCount, visibleOutside)
  if (acc.shanten <= 0) return []
  const accKinds = new Map(acc.tiles.map((a) => [a.kind, a]))
  const out: Shape[] = []
  for (let suit = 0; suit < 3; suit++) {
    const base = suit * 9
    for (const p of PATTERNS) {
      const len = p.pattern.length
      for (let x = 0; x + len <= 9; x++) {
        let ok = true
        for (let i = 0; i < len && ok; i++) if (counts13[base + x + i] !== p.pattern[i]) ok = false
        for (const d of [-2, -1, len, len + 1]) {
          const j = x + d
          if (j >= 0 && j < 9 && counts13[base + j] > 0) ok = false
        }
        if (!ok) continue
        // 辺張対子：1-2 / 8-9 を含む両面対子は辺張として扱う
        let name = p.name
        if (name === '両面対子' && (x === 0 || x + len === 9)) name = '辺張対子'
        const need = p.need.map((d) => base + x + d)
        if (!need.every((k) => accKinds.has(k))) continue
        const kinds: Kind[] = []
        for (let i = 0; i < len; i++) for (let n = 0; n < p.pattern[i]; n++) kinds.push(base + x + i)
        const near: Accept[] = []
        for (let d = -2; d < len + 2; d++) {
          const j = x + d
          if (j < 0 || j >= 9) continue
          const a = accKinds.get(base + j)
          if (a) near.push(a)
        }
        if (near.length === 0) continue
        out.push({ name, kinds, accept: near })
      }
    }
  }
  return out
}

// ---------- 待ちの形 ----------
export type WaitShape = '両面' | '嵌張' | '辺張' | '単騎' | 'シャンポン'
export interface WaitInfo {
  kind: Kind
  left: number
  shapes: WaitShape[]
}

/** 和了形（14枚）を 4面子1雀頭に分解し、和了牌 w の役割を調べる */
function winRoles(counts14: number[], w: Kind, meldCount: number): Set<WaitShape> {
  const roles = new Set<WaitShape>()
  const need = 4 - meldCount
  const c = counts14.slice()
  const sets: Kind[][] = []
  const rec = (i: number, head: Kind | null) => {
    while (i < 34 && c[i] === 0) i++
    if (i >= 34) {
      if (head === null || sets.length !== need) return
      // 和了牌が雀頭になる分け方 → 単騎
      if (head === w) roles.add('単騎')
      for (const s of sets) {
        if (!s.includes(w)) continue
        if (s[0] === s[1]) roles.add('シャンポン')
        else {
          const pos = s.indexOf(w)
          const n = numOf(s[0])
          if (pos === 1) roles.add('嵌張')
          else if ((pos === 2 && n === 1) || (pos === 0 && n === 7)) roles.add('辺張')
          else roles.add('両面')
        }
      }
      return
    }
    if (c[i] >= 3) {
      c[i] -= 3
      sets.push([i, i, i])
      rec(i, head)
      sets.pop()
      c[i] += 3
    }
    if (i < 27 && numOf(i) <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--, c[i + 1]--, c[i + 2]--
      sets.push([i, i + 1, i + 2])
      rec(i, head)
      sets.pop()
      c[i]++, c[i + 1]++, c[i + 2]++
    }
    if (head === null && c[i] >= 2) {
      c[i] -= 2
      rec(i, i)
      c[i] += 2
    }
  }
  rec(0, null)
  return roles
}

/** テンパイ（13枚）の待ちの形。七対子・国士の単騎も扱う */
export function waitShapes(counts13: number[], meldCount: number, visibleOutside: number[]): WaitInfo[] {
  const waits = waitingKinds(counts13, meldCount)
  const det = shantenDetail(counts13, meldCount)
  return waits.map((w) => {
    counts13[w]++
    const roles = winRoles(counts13, w, meldCount)
    counts13[w]--
    if (roles.size === 0 && (det.chiitoi === 0 || det.kokushi === 0)) roles.add('単騎')
    return { kind: w, left: Math.max(0, 4 - counts13[w] - visibleOutside[w]), shapes: [...roles] }
  })
}

/** 待ちの総称：多面張・ノベタン・両面など */
export function waitName(ws: WaitInfo[]): string {
  if (ws.length === 0) return ''
  if (ws.length >= 3) return '多面張'
  const all = new Set(ws.flatMap((w) => w.shapes))
  if (ws.length === 2 && ws.every((w) => w.shapes.length === 1 && w.shapes[0] === '単騎')) {
    const [a, b] = ws.map((w) => w.kind).sort((x, y) => x - y)
    if (!isHonor(a) && suitOf(a) === suitOf(b) && b - a === 3) return 'ノベタン'
  }
  if (ws.length === 2 && all.size === 1 && all.has('両面')) return '両面'
  if (ws.length === 2 && all.size === 1 && all.has('シャンポン')) return 'シャンポン'
  if (ws.length === 1) return ws[0].shapes.includes('嵌張') ? '嵌張' : ws[0].shapes.includes('辺張') ? '辺張' : ws[0].shapes.includes('単騎') ? '単騎' : ws[0].shapes[0] ?? ''
  return '複合'
}
