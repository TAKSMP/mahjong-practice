import { describe, expect, it } from 'vitest'
import { boxesOf, detectStrip, type RawImage } from '../image'
import { addTemplate, classify, emptyStore, featureForLearning, keyOf, prepare } from '../templates'

/** テスト用の「スクショ」を作る：暗い卓に、白い牌を横に並べる。牌ごとに違う模様を描く */
function makeShot(opts: { w: number; h: number; kinds: number[]; tw: number; th: number; x0: number; y0: number; drawGap?: number; noise?: number }): RawImage {
  const { w, h } = opts
  const data = new Uint8ClampedArray(w * h * 4)
  let seed = 7
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const i = (y * w + x) * 4
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
    data[i + 3] = 255
  }
  // 卓
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, 30 + (y % 7), 70, 50)
  const n = opts.kinds.length
  opts.kinds.forEach((k, idx) => {
    const gap = opts.drawGap && idx === n - 1 ? opts.drawGap : 0
    const tx = Math.round(opts.x0 + idx * opts.tw + gap)
    const ty = opts.y0
    for (let y = 0; y < opts.th; y++) {
      for (let x = 0; x < opts.tw; x++) {
        // 牌のふち（暗い線）
        const edge = x < 1 || x >= opts.tw - 1
        const c = edge ? 120 : 245 - Math.round((y / opts.th) * 12)
        put(tx + x, ty + y, c, c - 3, c - 15)
      }
    }
    // 模様：牌の種類ごとに決まった位置・色の四角
    const suit = Math.floor(k / 9)
    const col = [
      [200, 30, 30],
      [30, 80, 200],
      [20, 150, 60],
      [40, 40, 40],
    ][Math.min(3, suit)]
    const num = (k % 9) + 1
    for (let j = 0; j < Math.min(num, 9); j++) {
      const gx = (j % 3) / 3
      const gy = Math.floor(j / 3) / 3
      const bx = Math.round(tx + opts.tw * (0.15 + gx * 0.7))
      const by = Math.round(ty + opts.th * (0.12 + gy * 0.7))
      for (let y = 0; y < opts.th * 0.14; y++) for (let x = 0; x < opts.tw * 0.16; x++) put(bx + x, by + y, col[0], col[1], col[2])
    }
    if (suit === 3) {
      // 字牌：種類ごとに位置の違う太い線
      const yy = Math.round(ty + opts.th * (0.2 + (k - 27) * 0.09))
      for (let y = 0; y < opts.th * 0.06; y++) for (let x = opts.tw * 0.2; x < opts.tw * 0.8; x++) put(tx + Math.round(x), yy + y, 20, 20, 20)
    }
  })
  if (opts.noise) {
    for (let i = 0; i < w * h; i++) {
      const d = Math.round((rnd() - 0.5) * opts.noise)
      data[i * 4] += d
      data[i * 4 + 1] += d
      data[i * 4 + 2] += d
    }
  }
  return { w, h, data }
}

const HAND1 = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 28, 31, 33, 4]
const HAND2 = [2, 4, 9, 11, 18, 20, 27, 31, 33, 0, 1, 10, 19, 28]

describe('手牌の帯の検出', () => {
  it('13枚＋離れたツモ牌を見つける', () => {
    const img = makeShot({ w: 900, h: 420, kinds: HAND1, tw: 52, th: 72, x0: 60, y0: 320, drawGap: 18, noise: 10 })
    const s = detectStrip(img)!
    expect(s).not.toBeNull()
    expect(s.count).toBe(14)
    expect(s.gapAfter).toBe(13)
    expect(Math.abs(s.y0 - 320)).toBeLessThanOrEqual(4)
    expect(Math.abs(s.x0 - 60)).toBeLessThanOrEqual(4)
    // 枠が実際の牌とほぼ重なる
    const boxes = boxesOf(s)
    expect(Math.abs(boxes[13].x - (60 + 13 * 52 + 18))).toBeLessThanOrEqual(6)
  })

  it('すき間のない13枚も見つける', () => {
    const img = makeShot({ w: 900, h: 420, kinds: HAND1.slice(0, 13), tw: 52, th: 72, x0: 80, y0: 300 })
    const s = detectStrip(img)!
    expect(s.count).toBe(13)
    expect(s.gapAfter).toBeNull()
  })

  it('牌がない画像では null', () => {
    const img = makeShot({ w: 400, h: 300, kinds: [], tw: 40, th: 56, x0: 0, y0: 0 })
    expect(detectStrip(img)).toBeNull()
  })
})

describe('見本を覚えて、次のスクショで見分ける', () => {
  it('1枚目で教えた牌を、並び・位置・大きさが違う2枚目で正しく見分ける', () => {
    const img1 = makeShot({ w: 900, h: 420, kinds: HAND1, tw: 52, th: 72, x0: 60, y0: 320, drawGap: 18, noise: 8 })
    const s1 = detectStrip(img1)!
    let store = emptyStore()
    boxesOf(s1).forEach((b, i) => {
      store = addTemplate(store, keyOf(HAND1[i], false), featureForLearning(img1, b))
    })
    const img2 = makeShot({ w: 1000, h: 480, kinds: HAND2, tw: 58, th: 80, x0: 90, y0: 380, drawGap: 20, noise: 12 })
    const s2 = detectStrip(img2)!
    expect(s2.count).toBe(14)
    const prep = prepare(store)
    const got = boxesOf(s2).map((b) => classify(img2, b, prep))
    expect(got.map((r) => r.key)).toEqual(HAND2.map((k) => keyOf(k, false)))
    expect(got.every((r) => r.sure)).toBe(true)
  })

  it('見本がないときは、分からない（null）', () => {
    const img = makeShot({ w: 900, h: 420, kinds: HAND1, tw: 52, th: 72, x0: 60, y0: 320, drawGap: 18 })
    const s = detectStrip(img)!
    const r = classify(img, boxesOf(s)[0], [])
    expect(r.key).toBeNull()
    expect(r.sure).toBe(false)
  })

  it('同じ見本は増やさない', () => {
    const img = makeShot({ w: 900, h: 420, kinds: HAND1, tw: 52, th: 72, x0: 60, y0: 320, drawGap: 18 })
    const b = boxesOf(detectStrip(img)!)[0]
    let store = addTemplate(emptyStore(), '0', featureForLearning(img, b))
    store = addTemplate(store, '0', featureForLearning(img, b))
    expect(store.items.length).toBe(1)
  })
})
