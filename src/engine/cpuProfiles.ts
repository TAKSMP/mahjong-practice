// CPU の雀風プロファイル（キャラクター）を一元管理する。
// ・キャラクターID（内部）と表示名を分けている。表示名を変えても AI の特性は変わらない。
// ・プロ雀士モデルは、公開されている雀風・戦術解説を参考にした非公式のゲーム用 AI。
//   数値はゲーム用の仮設定で、本人の実測データではない。
// ・新しいモデルは PROFILES に1件足すだけで、設定画面と AI の両方に反映される。

import type { CpuLevel } from './ai'
import PRO_DATA from './proProfiles.json'

/** 雀風パラメータ（標準 AI＝1.00）。評価が近い候補どうしの選択や、戦術の重みに使う */
export interface StyleParams {
  aggression: number
  defense: number
  tileEfficiency: number
  speed: number
  handValue: number
  openCall: number
  closedHand: number
  riichi: number
  dama: number
  riskTolerance: number
  situationReading: number
  handFlexibility: number
  dealerPriority: number
  placementPriority: number
  lateGameTenpai: number
  safeTileRetention: number
  /** 役牌の最初の鳴き（門前の役牌ポン）を選ぶ傾向 */
  earlyYakuhaiCall: number
  /** 2シャンテン以上からの鳴き（遠鳴き・役牌以外）を選ぶ傾向 */
  distantCall: number
  /** シャンテン戻し（良形・高打点のために一歩戻す）を選ぶ傾向 */
  shantenBack: number
  /** 6ブロックを残す傾向（牌譜では未集計。1.0 固定） */
  sixBlockRetention: number
  /** 七対子に向かう傾向 */
  sevenPairsBias: number
  /** 対々和に向かう傾向（仮説） */
  allTripletsBias: number
}

export interface CpuProfile {
  /** 内部ID（保存データ・AI が使う。表示名を変えても変わらない） */
  id: string
  /** プロ雀士モデルか（true なら強さは「つよい」に固定） */
  pro: boolean
  /** 実名での表示名 */
  realName: string
  /** 匿名の雀風名（一般公開向け） */
  anonName: string
  /** 雀風のキャッチコピー */
  style: string
  /** 特徴の短い説明（設定画面のカード用） */
  description: string
  /** アバター（独自の抽象アイコン。写真・肖像は使わない） */
  avatar: { mark: string; color: string }
  params: StyleParams
  /** 雀風タグ（絞り込み用） */
  tags: string[]
  /** 係数の出どころ：mleague_kifu＝Mリーグ牌譜の集計から較正／hypothesis＝仮説のみ／design＝設計上の仮設定 */
  source: 'mleague_kifu' | 'hypothesis' | 'design' | 'none'
  /** 牌譜から集計した傾向（機会数つき）。表示用 */
  kifu?: Record<string, { numerator: number; denominator: number; rate: number; mean30: number; shrink: number } | null>
  /** ユーザーがこの端末で係数を調整したか */
  tuned?: boolean
  /** 牌譜から較正した条件別の補正（親・子、巡目、局開始時の順位など）。信頼性を確かめられた条件だけ */
  cond?: SituationalCond | null
}

export type CondTag = 'dealer' | 'child' | 'early' | 'mid' | 'late' | 'top' | 'last' | 'vsDealer'
/** call＝鳴き（副露・役牌・遠鳴き）、riichi＝リーチ、push＝押し（リスク許容） */
export type SituationalCond = Partial<Record<'call' | 'riichi' | 'push', Partial<Record<CondTag, number>>>>

const BASE: StyleParams = {
  aggression: 1,
  defense: 1,
  tileEfficiency: 1,
  speed: 1,
  handValue: 1,
  openCall: 1,
  closedHand: 1,
  riichi: 1,
  dama: 1,
  riskTolerance: 1,
  situationReading: 1,
  handFlexibility: 1,
  dealerPriority: 1,
  placementPriority: 1,
  lateGameTenpai: 1,
  safeTileRetention: 1,
  earlyYakuhaiCall: 1,
  distantCall: 1,
  shantenBack: 1,
  sixBlockRetention: 1,
  sevenPairsBias: 1,
  allTripletsBias: 1,
}

const STANDARD: CpuProfile = {
  id: 'standard',
  pro: false,
  realName: '標準AI',
  anonName: '標準AI',
  style: 'バランス型',
  description: '攻守・速度・打点のバランスを取る基本の AI。強さを3段階から選べます。',
  avatar: { mark: '標', color: '#5b7bb5' },
  params: { ...BASE },
  tags: ['バランス'],
  source: 'none',
}

const COLORS = ['#c0587e', '#3f9a8f', '#d0703a', '#8a62c4', '#4f86c6', '#b8883a', '#5f9e4f', '#c45a4a', '#6a6fc2', '#2f8fa6']

interface RawPro {
  id: string
  realName: string
  anonName: string
  designNotes: string
  tags: string[]
  params: Partial<StyleParams>
  source: CpuProfile['source']
  kifu: CpuProfile['kifu']
  cond?: SituationalCond | null
}

/** 匿名名が同じモデルには、Ⅰ・Ⅱ を付けて区別する */
function uniqueAnon(list: RawPro[]): Map<string, string> {
  const count = new Map<string, number>()
  for (const p of list) count.set(p.anonName, (count.get(p.anonName) ?? 0) + 1)
  const seen = new Map<string, number>()
  const out = new Map<string, string>()
  for (const p of list) {
    if ((count.get(p.anonName) ?? 0) > 1) {
      const n = (seen.get(p.anonName) ?? 0) + 1
      seen.set(p.anonName, n)
      out.set(p.id, `${p.anonName}${['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][n - 1]}`)
    } else out.set(p.id, p.anonName)
  }
  return out
}

const RAW = (PRO_DATA as { profiles: RawPro[] }).profiles
const ANON = uniqueAnon(RAW)

export const PROFILES: CpuProfile[] = [
  STANDARD,
  ...RAW.map((r, i) => {
    const anon = ANON.get(r.id) ?? r.anonName
    return {
      id: r.id,
      pro: true,
      realName: `${r.realName}モデル`,
      anonName: anon,
      style: r.anonName,
      description: r.designNotes,
      // 独自の抽象アバター（雀風名の1文字目）。写真・肖像は使わない
      avatar: { mark: anon.replace(/^(標準|局面|精密|柔軟|高速|変則|先制|積極|堅実|門前|均衡|慎重|ダマ|テンポ|重厚|デジタル|対子)?/, '').slice(0, 1) || anon.slice(0, 1), color: COLORS[i % COLORS.length] },
      params: { ...BASE, ...r.params },
      tags: r.tags,
      source: r.source,
      kifu: r.kifu,
      cond: r.cond ?? null,
    } satisfies CpuProfile
  }),
]

/** 以前のバージョンのID（4名のころ）→ 今のID */
export const LEGACY_IDS: Record<string, string> = {
  okada: 'okada_sayaka',
  shibukawa: 'shibukawa_nanba',
  sasaki: 'sasaki_hisato',
  kurosawa: 'kurosawa_saki',
}

export const PRO_META = {
  condMethod: (PRO_DATA as { condMethod?: string }).condMethod ?? '',
  asOf: (PRO_DATA as { asOf: string }).asOf,
  kifu: (PRO_DATA as { kifuSource: { dateRange: string[]; games: number; kyoku: number; name: string; url: string; license: string } }).kifuSource,
  method: (PRO_DATA as { method: string }).method,
}

export const PROFILE_DISCLAIMER =
  'プロ雀士モデルは、公開されている雀風や戦術解説を参考にした非公式のゲーム用AIです。本人の思考や打牌を完全に再現するものではありません。'

/** 牌譜から較正したままの値（ユーザーの調整を含まない） */
export function baseProfileById(id: string | undefined): CpuProfile {
  const real = id && LEGACY_IDS[id] ? LEGACY_IDS[id] : id
  return PROFILES.find((p) => p.id === real) ?? PROFILES[0]
}

// ---- 雀風の調整（ユーザーがこの端末で変えた係数。プロ雀士モデルだけ。標準AIは学習の基準なので変えない） ----
export type StyleOverrides = Record<string, Partial<StyleParams>>
const OV_KEY = 'mj-practice:style-overrides'
export const PARAM_MIN = 0.6
export const PARAM_MAX = 1.6
const clampParam = (v: number) => Math.round(Math.max(PARAM_MIN, Math.min(PARAM_MAX, v)) * 1000) / 1000
const TUNED = new Map<string, CpuProfile>()

function rebuildTuned(ov: StyleOverrides) {
  TUNED.clear()
  for (const [id, part] of Object.entries(ov)) {
    const p = PROFILES.find((x) => x.id === id)
    if (!p || !p.pro || !part) continue
    const params = { ...p.params }
    let changed = false
    for (const [k, v] of Object.entries(part)) {
      if (typeof v !== 'number' || !(k in params) || !Number.isFinite(v)) continue
      params[k as keyof StyleParams] = clampParam(v)
      changed = true
    }
    if (changed) TUNED.set(id, { ...p, params, tuned: true })
  }
}

export function loadStyleOverrides(): StyleOverrides {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(OV_KEY) || '{}')
    return v && typeof v === 'object' ? (v as StyleOverrides) : {}
  } catch {
    return {}
  }
}

/** 調整を保存して、すぐに AI へ反映する */
export function saveStyleOverrides(ov: StyleOverrides) {
  const clean: StyleOverrides = {}
  for (const [id, part] of Object.entries(ov)) {
    const base = PROFILES.find((x) => x.id === id)
    if (!base?.pro || !part) continue
    const diff: Partial<StyleParams> = {}
    for (const [k, v] of Object.entries(part)) {
      if (typeof v === 'number' && Math.abs(clampParam(v) - base.params[k as keyof StyleParams]) > 0.0005) diff[k as keyof StyleParams] = clampParam(v)
    }
    if (Object.keys(diff).length) clean[id] = diff
  }
  try {
    globalThis.localStorage?.setItem(OV_KEY, JSON.stringify(clean))
  } catch {
    /* 保存できなくても、この画面を開いている間は反映する */
  }
  rebuildTuned(clean)
}

rebuildTuned(loadStyleOverrides())

export function profileById(id: string | undefined): CpuProfile {
  const real = id && LEGACY_IDS[id] ? LEGACY_IDS[id] : id
  return (real && TUNED.get(real)) || PROFILES.find((p) => p.id === real) || PROFILES[0]
}

/** 表示名（実名表記か匿名表記か） */
export function profileLabel(p: CpuProfile, realNames: boolean): string {
  return realNames ? p.realName : p.anonName
}

/** 設定画面の能力値グラフ（6項目）。強さが低いほど全体を控えめに見せる */
export const RADAR_KEYS = [
  { key: 'aggression', label: '攻撃' },
  { key: 'defense', label: '守備' },
  { key: 'speed', label: '速度' },
  { key: 'handValue', label: '打点' },
  { key: 'openCall', label: '副露' },
  { key: 'situationReading', label: '読み' },
] as const

const LEVEL_SCALE: Record<CpuLevel, number> = { weak: 0.62, normal: 0.8, strong: 1 }

/** 0〜1 の棒の長さ。標準のつよい＝0.7 付近、パラメータ 1.3 で満タン */
export function radarValues(p: CpuProfile, level: CpuLevel): number[] {
  return RADAR_KEYS.map(({ key }) => Math.max(0.08, Math.min(1, ((p.params[key] - 0.3) / 1.0) * LEVEL_SCALE[level])))
}

/** プロ雀士モデルのカードに出す「雀風の傾向」（牌譜から較正した係数。本人の能力値ではない） */
export const TENDENCY_KEYS = [
  { key: 'openCall', label: '副露' },
  { key: 'earlyYakuhaiCall', label: '役牌' },
  { key: 'distantCall', label: '遠鳴き' },
  { key: 'riichi', label: 'リーチ' },
  { key: 'dama', label: 'ダマ' },
  { key: 'riskTolerance', label: '押し' },
] as const

/** 係数 0.6〜1.6 を棒の長さ 0〜1 に（1.0＝30名の平均＝真ん中） */
export function tendencyValues(p: CpuProfile): number[] {
  return TENDENCY_KEYS.map(({ key }) => Math.max(0.04, Math.min(1, (p.params[key] - 0.6) / 1.0)))
}

const COND_JP: Record<CondTag, string> = { dealer: '親番', child: '子番', early: '序盤', mid: '中盤', late: '終盤', top: 'トップ目', last: 'ラス目', vsDealer: '親リーチを受けたとき' }
const GROUP_JP = { call: '鳴き', riichi: 'リーチ', push: '押し' } as const

/** 条件別の傾向の短い説明（差が大きいものから最大3つ）。例：「トップ目で鳴きが増える」 */
export function condSummary(p: CpuProfile): string[] {
  const out: { v: number; text: string }[] = []
  for (const [g, row] of Object.entries(p.cond ?? {})) {
    for (const [tg, v] of Object.entries(row ?? {})) {
      if (typeof v !== 'number' || Math.abs(v - 1) < 0.08) continue
      out.push({ v: Math.abs(v - 1), text: `${COND_JP[tg as CondTag]}で${GROUP_JP[g as keyof typeof GROUP_JP]}が${v > 1 ? '増える' : '減る'}` })
    }
  }
  return out.sort((a, b) => b.v - a.v).slice(0, 3).map((x) => x.text)
}
