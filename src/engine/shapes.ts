// ShapeAnalyzer：手牌の中の複合形（両面対子・リャンカン・連続形・亜両面・ノベタン など）を見つける。
// 名前を付けるだけでなく、その形を残したときの「実際の有効牌」を、牌を足して数え直して求める。

import { shanten } from './shanten'
import { toCounts, type Kind, type Tile } from './tiles'

export type ShapeType =
  | '両面対子'
  | '嵌張対子'
  | 'リャンカン'
  | '4連形'
  | '5連形'
  | '6連形'
  | '亜両面'
  | '中ぶくれ'
  | '暗刻＋順子'

export interface Shape {
  type: ShapeType
  /** 形を作っている牌の種類（小さい順・重複あり） */
  kinds: Kind[]
  /** 表示用（例：3萬4萬4萬） */
  label: string
  /** この形を「ほかから切り離して」見たときに、手を進める牌（＝有効牌）の種類 */
  improves: Kind[]
  /** 一言の説明 */
  note: string
}

const NOTE: Record<ShapeType, string> = {
  両面対子: '両面の搭子と対子の両方として働く。順子にも刻子にもなれる',
  嵌張対子: '嵌張と対子の両方として働く',
  リャンカン: '嵌張が2つ重なった形。真ん中か両端の2種類で面子になる',
  '4連形': '面子＋1枚。両端と真ん中寄りの牌で受けが広い（ノベタンにもなる）',
  '5連形': '面子＋両面で、受けがとても広い（三面張の形にもなる）',
  '6連形': '2面子の形。どちらの端にも伸びられる',
  亜両面: '両面＋対子がくっついた形。両面と雀頭候補を兼ねる',
  中ぶくれ: '真ん中が重なった形（3445 など）。順子＋単騎にも、両面＋対子にも取れる',
  '暗刻＋順子': '暗刻と隣の牌が組み合わさり、多面待ちになりやすい',
}

function suitSlice(counts: number[], suit: number): number[] {
  return counts.slice(suit * 9, suit * 9 + 9)
}

/** 形だけを取り出して、何を引くと面子・搭子が良くなるかを、実際に足して確かめる */
function improvesOf(kinds: Kind[]): Kind[] {
  const c = new Array(34).fill(0)
  for (const k of kinds) c[k]++
  // 形の枚数に見合う面子の枠だけを空けて、形だけの手としてシャンテン数を測る
  const melds = Math.max(0, 4 - Math.ceil(kinds.length / 3))
  const base = shanten(c, melds)
  const out: Kind[] = []
  const suit = Math.floor(kinds[0] / 9)
  for (let k = Math.max(Math.min(...kinds) - 2, suit * 9); k <= Math.min(Math.max(...kinds) + 2, suit * 9 + 8); k++) {
    if (c[k] >= 4) continue
    c[k]++
    if (shanten(c, melds) < base) out.push(k)
    c[k]--
  }
  return out
}

/** 344萬 のような短い表記 */
export function compactLabel(kinds: Kind[]): string {
  const suit = Math.floor(kinds[0] / 9)
  return kinds.map((k) => (k % 9) + 1).join('') + ['萬', '筒', '索'][suit]
}

function make(type: ShapeType, kinds: Kind[]): Shape {
  return { type, kinds, label: compactLabel(kinds), improves: improvesOf(kinds), note: NOTE[type] }
}

/** 手牌（13〜14枚）の複合形を探す。重なった形は大きい方を優先する */
export function analyzeShapes(hand: Tile[] | number[], isCounts = false): Shape[] {
  const counts = isCounts ? (hand as number[]).slice() : toCounts(hand as Tile[])
  const found: Shape[] = []
  for (let suit = 0; suit < 3; suit++) {
    const c = suitSlice(counts, suit)
    const k = (i: number) => suit * 9 + i
    const used = new Array(9).fill(0)
    const free = (i: number, n = 1) => c[i] - used[i] >= n
    const take = (idx: number[]) => idx.forEach((i) => used[i]++)
    // 連続形（6→5→4 の順で大きいものから）
    for (const len of [6, 5, 4]) {
      for (let i = 0; i + len <= 9; i++) {
        let ok = true
        for (let j = 0; j < len; j++) if (!free(i + j)) ok = false
        if (!ok) continue
        // 両隣が続いている場合は、もっと長い形の一部なので飛ばす
        if (i > 0 && free(i - 1)) continue
        const idx = Array.from({ length: len }, (_, j) => i + j)
        take(idx)
        found.push(make(`${len}連形` as ShapeType, idx.map(k)))
      }
    }
    // 暗刻＋隣（3335 / 3334 など）
    for (let i = 0; i < 9; i++) {
      if (!free(i, 3)) continue
      for (const d of [1, 2, -1, -2]) {
        const j = i + d
        if (j < 0 || j > 8 || !free(j)) continue
        take([i, i, i, j])
        const idx = [i, i, i, j].sort((a, b) => a - b)
        found.push(make('暗刻＋順子', idx.map(k)))
        break
      }
    }
    // 中ぶくれ 3445
    for (let i = 0; i + 2 < 9; i++) {
      if (free(i) && free(i + 1, 2) && free(i + 2)) {
        take([i, i + 1, i + 1, i + 2])
        found.push(make('中ぶくれ', [k(i), k(i + 1), k(i + 1), k(i + 2)]))
      }
    }
    // 亜両面 3455 / 3345
    for (let i = 0; i + 2 < 9; i++) {
      if (free(i) && free(i + 1) && free(i + 2, 2)) {
        take([i, i + 1, i + 2, i + 2])
        found.push(make('亜両面', [k(i), k(i + 1), k(i + 2), k(i + 2)]))
      } else if (free(i, 2) && free(i + 1) && free(i + 2)) {
        take([i, i, i + 1, i + 2])
        found.push(make('亜両面', [k(i), k(i), k(i + 1), k(i + 2)]))
      }
    }
    // 両面対子 344 / 334（端の 1・9 を含まない両面）
    for (let i = 0; i + 1 < 9; i++) {
      const ryanmen = i >= 1 && i + 1 <= 7
      if (!ryanmen) continue
      if (free(i) && free(i + 1, 2)) {
        take([i, i + 1, i + 1])
        found.push(make('両面対子', [k(i), k(i + 1), k(i + 1)]))
      } else if (free(i, 2) && free(i + 1)) {
        take([i, i, i + 1])
        found.push(make('両面対子', [k(i), k(i), k(i + 1)]))
      }
    }
    // 嵌張対子 244 / 224
    for (let i = 0; i + 2 < 9; i++) {
      if (free(i) && free(i + 2, 2) && !free(i + 1)) {
        take([i, i + 2, i + 2])
        found.push(make('嵌張対子', [k(i), k(i + 2), k(i + 2)]))
      } else if (free(i, 2) && free(i + 2) && !free(i + 1)) {
        take([i, i, i + 2])
        found.push(make('嵌張対子', [k(i), k(i), k(i + 2)]))
      }
    }
    // リャンカン 135
    for (let i = 0; i + 4 < 9; i++) {
      if (free(i) && free(i + 2) && free(i + 4) && !free(i + 1) && !free(i + 3)) {
        take([i, i + 2, i + 4])
        found.push(make('リャンカン', [k(i), k(i + 2), k(i + 4)]))
      }
    }
  }
  return found
}

/** 二度受け（同じ牌を待つ搭子が2つある：1223 の 2・3 待ちの重なり、2334 など）の検出 */
export function nidoUke(counts: number[]): { kinds: Kind[]; wait: Kind }[] {
  const out: { kinds: Kind[]; wait: Kind }[] = []
  for (let suit = 0; suit < 3; suit++) {
    for (let i = 0; i + 3 < 9; i++) {
      const k = suit * 9 + i
      // 2334 型（23 と 34 が両方 1・4／2・5 を待つ…ではなく、23・34 の両面が重なる）
      if (counts[k] >= 1 && counts[k + 1] >= 2 && counts[k + 2] >= 1 && counts[k + 3] === 0) {
        out.push({ kinds: [k, k + 1, k + 1, k + 2], wait: k + 3 })
      }
    }
    // 1133・3355 のような同じ嵌張の重なり（2・4 待ち）
    for (let i = 0; i + 2 < 9; i++) {
      const k = suit * 9 + i
      if (counts[k] >= 2 && counts[k + 2] >= 2 && counts[k + 1] === 0) out.push({ kinds: [k, k, k + 2, k + 2], wait: k + 1 })
    }
  }
  return out
}
