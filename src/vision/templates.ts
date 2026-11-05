// 牌の見本（端末に保存）と、見本との照合
// 見本は、あなたが牌の名前を教えたときの画像から作る。アプリには牌の絵を入れていない。

import { featureOf, normalize, shiftedFeatures, similarity, type Box, type RawImage } from './image'

/** 牌の種類。赤5は `13r` のように r をつける */
export type TileKey = string

export const keyOf = (kind: number, red: boolean): TileKey => `${kind}${red ? 'r' : ''}`
export const parseKey = (k: TileKey) => ({ kind: Number.parseInt(k, 10), red: k.endsWith('r') })

export interface Template {
  k: TileKey
  /** 特徴（縮小した RGB）を base64 にしたもの */
  f: string
}

export interface TemplateStore {
  v: 1
  items: Template[]
}

const KEY = 'mj-practice:vision'
/** 1種類あたりの見本の数の上限 */
const MAX_PER_KEY = 5

export function emptyStore(): TemplateStore {
  return { v: 1, items: [] }
}

export function loadStore(): TemplateStore {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return emptyStore()
    const s = JSON.parse(raw) as Partial<TemplateStore>
    if (s && s.v === 1 && Array.isArray(s.items)) return { v: 1, items: s.items.filter((t) => typeof t.k === 'string' && typeof t.f === 'string') }
  } catch {
    // 読めないときは、見本なしから
  }
  return emptyStore()
}

export function saveStore(s: TemplateStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // 保存できない環境でも、その場では使える
  }
}

function toB64(a: Uint8Array): string {
  let s = ''
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i])
  return btoa(s)
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s)
  const a = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i)
  return a
}

export interface Prepared {
  k: TileKey
  v: Float32Array
}

/** 照合用に、見本を比べやすい形にしておく */
export function prepare(s: TemplateStore): Prepared[] {
  return s.items.map((t) => ({ k: t.k, v: normalize(fromB64(t.f)) }))
}

/** 見本を1つ足す。ほとんど同じ見本がすでにあれば足さない。多すぎる種類は古いものから消す */
export function addTemplate(s: TemplateStore, k: TileKey, feat: Uint8Array): TemplateStore {
  const v = normalize(feat)
  const same = s.items.filter((t) => t.k === k)
  if (same.some((t) => similarity(normalize(fromB64(t.f)), v) > 0.99)) return s
  let items = [...s.items, { k, f: toB64(feat) }]
  const mine = items.filter((t) => t.k === k)
  if (mine.length > MAX_PER_KEY) {
    const drop = mine[0]
    items = items.filter((t) => t !== drop)
  }
  return { v: 1, items }
}

/** 枠の中の牌の、見本と比べるための特徴（ずらさない基準のもの） */
export function featureForLearning(img: RawImage, b: Box): Uint8Array {
  return featureOf(img, b)
}

export interface Reading {
  /** いちばん似ている牌。見本がなければ null */
  key: TileKey | null
  /** 似ている度合い（-1〜1） */
  score: number
  /** 2番目に似ている別の牌との差 */
  margin: number
  /** 自信があるか（ないときは、画面で確認してもらう） */
  sure: boolean
}

/**
 * これより似ていれば、自信あり。同じアプリのスクショなら、同じ牌はほぼ同じ絵なので 0.97 以上になる。
 * 萬子どうし（萬の字が同じ）は、違う牌でも 0.85 くらいまで似るので、高めにしておく。
 */
export const SURE_SCORE = 0.93
export const SURE_MARGIN = 0.03
/** これより似ていなければ、見本のない牌として「？」にする（間違った名前を出さない） */
export const GUESS_MIN = 0.8

/** 1枚の牌を見分ける */
export function classify(img: RawImage, b: Box, prepared: Prepared[]): Reading {
  if (prepared.length === 0) return { key: null, score: 0, margin: 0, sure: false }
  const qs = shiftedFeatures(img, b)
  // 種類ごとに、いちばん似ている値
  const best = new Map<TileKey, number>()
  for (const t of prepared) {
    let m = -1
    for (const q of qs) {
      const s = similarity(q, t.v)
      if (s > m) m = s
    }
    if (m > (best.get(t.k) ?? -2)) best.set(t.k, m)
  }
  const ranked = [...best.entries()].sort((a, c) => c[1] - a[1])
  const [k1, s1] = ranked[0]
  const s2 = ranked[1]?.[1] ?? -1
  const margin = s1 - s2
  if (s1 < GUESS_MIN) return { key: null, score: s1, margin, sure: false }
  return { key: k1, score: s1, margin, sure: s1 >= SURE_SCORE && margin >= SURE_MARGIN }
}

/** 見本がある牌の種類の数 */
export function knownKinds(s: TemplateStore): number {
  return new Set(s.items.map((t) => t.k)).size
}
