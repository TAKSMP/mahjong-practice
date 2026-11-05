// スクショ読み取りの画像処理（ブラウザに依存しない部分）
// 画像は RGBA の配列。座標はすべてピクセル単位。

export interface RawImage {
  w: number
  h: number
  /** RGBA（1ピクセル4バイト） */
  data: Uint8ClampedArray
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** 手牌が並んでいる帯。count 枚を等しい幅で並べ、gapAfter のあとに gap だけすき間（ツモ牌）がある */
export interface Strip {
  x0: number
  x1: number
  y0: number
  y1: number
  count: number
  /** すき間の前にある牌の枚数（ツモ牌を離して置くアプリ向け）。null ならすき間なし */
  gapAfter: number | null
  /** すき間の幅（ピクセル） */
  gap: number
}

/** 帯の中の、1枚ずつの牌の枠 */
export function boxesOf(s: Strip): Box[] {
  const gap = s.gapAfter !== null && s.gapAfter > 0 && s.gapAfter < s.count ? s.gap : 0
  const tw = (s.x1 - s.x0 - gap) / Math.max(1, s.count)
  const out: Box[] = []
  for (let i = 0; i < s.count; i++) {
    const x = s.x0 + tw * i + (gap && i >= (s.gapAfter as number) ? gap : 0)
    out.push({ x, y: s.y0, w: tw, h: s.y1 - s.y0 })
  }
  return out
}

/** 牌の表面らしい色か（白〜クリーム色：明るくて、色味が少ない） */
function isFace(r: number, g: number, b: number): boolean {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  return mn >= 160 && mx - mn <= 75
}

/** ゆるく平均をとる（ノイズを減らす） */
function smooth(a: number[], r: number): number[] {
  const out = new Array(a.length).fill(0)
  for (let i = 0; i < a.length; i++) {
    let s = 0
    let n = 0
    for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) {
      s += a[j]
      n++
    }
    out[i] = s / n
  }
  return out
}

/** 手牌の数として自然な枚数（13・14枚、鳴いたあとの 10・11枚 など） */
const VALID_COUNTS = [14, 13, 11, 10, 8, 7, 5, 4, 2, 1]

/** 周期（牌1枚の幅）を、列ごとの明るさの並びから見つける */
function findPeriod(prof: number[], minP: number, maxP: number): number | null {
  const n = prof.length
  if (n < minP * 3) return null
  const mean = prof.reduce((a, b) => a + b, 0) / n
  const v = prof.map((x) => x - mean)
  let best = -Infinity
  let bestP: number | null = null
  for (let p = Math.max(2, Math.floor(minP)); p <= Math.min(Math.floor(maxP), Math.floor(n / 2)); p++) {
    let s = 0
    let c = 0
    for (let i = 0; i + p < n; i++) {
      s += v[i] * v[i + p]
      c++
    }
    const score = s / Math.max(1, c)
    if (score > best) {
      best = score
      bestP = p
    }
  }
  return best > 0 ? bestP : null
}

/**
 * 手牌の帯を探す。画面の下のほうで、牌の白い表面が横にたくさん並んでいる所を探す。
 * 見つからなければ null（そのときは、画面で枠を手で合わせてもらう）。
 */
export function detectStrip(img: RawImage): Strip | null {
  const { w, h, data } = img
  const yStart = Math.floor(h * 0.35)
  // 行ごとの「牌の表面」の割合
  const rowFrac: number[] = new Array(h).fill(0)
  for (let y = yStart; y < h; y++) {
    let c = 0
    let i = y * w * 4
    for (let x = 0; x < w; x++, i += 4) if (isFace(data[i], data[i + 1], data[i + 2])) c++
    rowFrac[y] = c / w
  }
  const rs = smooth(rowFrac, 1)
  // 割合が高い行のまとまり
  type Run = { y0: number; y1: number; score: number }
  const runs: Run[] = []
  let start = -1
  for (let y = yStart; y <= h; y++) {
    const on = y < h && rs[y] >= 0.15
    if (on && start < 0) start = y
    if (!on && start >= 0) {
      const len = y - start
      if (len >= h * 0.04) {
        let s = 0
        for (let k = start; k < y; k++) s += rs[k]
        // 下にあるほど手牌らしい
        runs.push({ y0: start, y1: y, score: s * (0.6 + (0.4 * y) / h) })
      }
      start = -1
    }
  }
  if (runs.length === 0) return null
  runs.sort((a, b) => b.score - a.score)
  const { y0, y1 } = runs[0]
  const bandH = y1 - y0
  // 列ごとの「牌の表面」の割合（帯の中だけ）
  const colFrac: number[] = new Array(w).fill(0)
  for (let x = 0; x < w; x++) {
    let c = 0
    for (let y = y0; y < y1; y++) {
      const i = (y * w + x) * 4
      if (isFace(data[i], data[i + 1], data[i + 2])) c++
    }
    colFrac[x] = c / bandH
  }
  const cs = smooth(colFrac, 1)
  const on = cs.map((v) => v >= 0.3)
  // 牌の幅の目安（牌の表面は 縦:横 ≒ 4:3）
  const tw0 = bandH * 0.75
  // 表面の列のまとまり（牌の中の模様で少し切れても、つなげる）
  type Seg = { x0: number; x1: number }
  const segs: Seg[] = []
  let sx = -1
  let lastOn = -1
  for (let x = 0; x <= w; x++) {
    const v = x < w && on[x]
    if (v) {
      if (sx < 0) sx = x
      else if (x - lastOn > tw0 * 0.12) {
        segs.push({ x0: sx, x1: lastOn + 1 })
        sx = x
      }
      lastOn = x
    }
  }
  if (sx >= 0) segs.push({ x0: sx, x1: lastOn + 1 })
  if (segs.length === 0) return null
  // いちばん長いまとまりが手牌の本体
  const main = segs.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a))
  if (main.x1 - main.x0 < tw0 * 0.8) return null
  // その右に、少し離れて牌1枚ぶんのまとまりがあれば、ツモ牌
  const after = segs.find((s) => s.x0 >= main.x1 && s.x0 - main.x1 <= tw0 * 1.2 && s.x1 - s.x0 >= tw0 * 0.6 && s.x1 - s.x0 <= tw0 * 1.4)
  // 牌1枚の幅：模様のくり返しから求める（だめなら縦横比から）
  const prof = cs.slice(main.x0, main.x1)
  const period = findPeriod(prof, tw0 * 0.55, tw0 * 1.4)
  const tw = period ?? tw0
  const raw = (main.x1 - main.x0) / tw
  const mainCount = snapCount(raw, !!after)
  if (after) {
    const twMain = (main.x1 - main.x0) / mainCount
    return {
      x0: main.x0,
      x1: Math.min(w, after.x0 + twMain),
      y0,
      y1,
      count: mainCount + 1,
      gapAfter: mainCount,
      gap: Math.max(0, after.x0 - main.x1),
    }
  }
  return { x0: main.x0, x1: main.x1, y0, y1, count: mainCount, gapAfter: null, gap: 0 }
}

/** 推定した枚数を、手牌として自然な枚数に合わせる。ツモ牌が離れているなら、本体は 3n+1 枚 */
function snapCount(raw: number, withDraw: boolean): number {
  const cands = withDraw ? [13, 10, 7, 4, 1] : VALID_COUNTS
  let best = cands[0]
  for (const c of cands) if (Math.abs(c - raw) < Math.abs(best - raw)) best = c
  return best
}

// ------------------------------------------------------------------ 牌の特徴

/** 特徴の大きさ（縦横のマス数） */
export const FEAT_W = 14
export const FEAT_H = 18

/**
 * 牌の枠の内側を縮小して、色の並び（RGB）を取り出す。
 * dx, dy は枠をずらす量（枠のずれに強くするため、少しずつずらして比べる）
 */
export function featureOf(img: RawImage, b: Box, dx = 0, dy = 0): Uint8Array {
  const { w, h, data } = img
  // 枠のふちは隣の牌や影が入りやすいので、少し内側を使う
  const ix = b.w * 0.1
  const iy = b.h * 0.08
  const x0 = b.x + ix + dx
  const y0 = b.y + iy + dy
  const cw = (b.w - ix * 2) / FEAT_W
  const ch = (b.h - iy * 2) / FEAT_H
  const out = new Uint8Array(FEAT_W * FEAT_H * 3)
  for (let gy = 0; gy < FEAT_H; gy++) {
    for (let gx = 0; gx < FEAT_W; gx++) {
      let r = 0
      let g = 0
      let bl = 0
      let n = 0
      const sx0 = Math.floor(x0 + gx * cw)
      const sy0 = Math.floor(y0 + gy * ch)
      const sx1 = Math.max(sx0 + 1, Math.floor(x0 + (gx + 1) * cw))
      const sy1 = Math.max(sy0 + 1, Math.floor(y0 + (gy + 1) * ch))
      for (let y = sy0; y < sy1; y++) {
        if (y < 0 || y >= h) continue
        for (let x = sx0; x < sx1; x++) {
          if (x < 0 || x >= w) continue
          const i = (y * w + x) * 4
          r += data[i]
          g += data[i + 1]
          bl += data[i + 2]
          n++
        }
      }
      const o = (gy * FEAT_W + gx) * 3
      out[o] = n ? r / n : 0
      out[o + 1] = n ? g / n : 0
      out[o + 2] = n ? bl / n : 0
    }
  }
  return out
}

/** 比べるための形にする（平均を引いて、長さを1に） */
export function normalize(f: Uint8Array): Float32Array {
  let mean = 0
  for (let i = 0; i < f.length; i++) mean += f[i]
  mean /= f.length
  const v = new Float32Array(f.length)
  let norm = 0
  for (let i = 0; i < f.length; i++) {
    v[i] = f[i] - mean
    norm += v[i] * v[i]
  }
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < f.length; i++) v[i] /= norm
  return v
}

export function similarity(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

/** 枠を少しずつずらした特徴（3×3通り） */
export function shiftedFeatures(img: RawImage, b: Box): Float32Array[] {
  const out: Float32Array[] = []
  const sx = b.w * 0.05
  const sy = b.h * 0.04
  for (const dy of [-sy, 0, sy]) for (const dx of [-sx, 0, sx]) out.push(normalize(featureOf(img, b, dx, dy)))
  return out
}
