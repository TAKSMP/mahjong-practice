// CPU の雀風プロファイル（キャラクター）を一元管理する。
// ・キャラクターID（内部）と表示名を分けている。表示名を変えても AI の特性は変わらない。
// ・プロ雀士モデルは、公開されている雀風・戦術解説を参考にした非公式のゲーム用 AI。
//   数値はゲーム用の仮設定で、本人の実測データではない。
// ・新しいモデルは PROFILES に1件足すだけで、設定画面と AI の両方に反映される。

import type { CpuLevel } from './ai'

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
}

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
}

export const PROFILES: CpuProfile[] = [
  {
    id: 'standard',
    pro: false,
    realName: '標準AI',
    anonName: '標準AI',
    style: 'バランス型',
    description: '攻守・速度・打点のバランスを取る基本の AI。強さを3段階から選べます。',
    avatar: { mark: '標', color: '#5b7bb5' },
    params: { ...BASE },
  },
  {
    id: 'okada',
    pro: true,
    realName: '岡田紗佳モデル',
    anonName: '堅実先制型',
    style: '堅実な攻守と先制攻撃',
    description: '無理な放銃を避けつつ、良形の先制リーチを積極的に打つ。門前の手作りをやや重視。',
    avatar: { mark: '堅', color: '#c0587e' },
    params: { ...BASE, aggression: 1.0, defense: 1.15, openCall: 0.9, riichi: 1.15, handValue: 1.05, situationReading: 1.05, closedHand: 1.1, speed: 1.0, safeTileRetention: 1.1 },
  },
  {
    id: 'shibukawa',
    pro: true,
    realName: '渋川難波モデル',
    anonName: '精密分析型',
    style: '局面分析とメリハリの押し引き',
    description: '河・副露・手出しをよく見て、手の価値を細かく評価。勝負所では押し、不利なら早めに撤退。',
    avatar: { mark: '析', color: '#3f9a8f' },
    params: { ...BASE, aggression: 1.05, defense: 1.15, openCall: 1.1, riichi: 1.0, handValue: 1.05, situationReading: 1.25, handFlexibility: 1.15, speed: 1.05, placementPriority: 1.1 },
  },
  {
    id: 'sasaki',
    pro: true,
    realName: '佐々木寿人モデル',
    anonName: '積極リーチ型',
    style: '先制リーチと積極的な攻撃',
    description: '先制テンパイの価値を高く見て、リーチで攻める。親番の勝負を重視し、勝負手ではリスクも取る。',
    avatar: { mark: '攻', color: '#d0703a' },
    params: { ...BASE, aggression: 1.2, defense: 1.0, openCall: 0.85, riichi: 1.25, handValue: 1.1, situationReading: 1.05, speed: 1.1, riskTolerance: 1.15, dealerPriority: 1.2, dama: 0.85, closedHand: 1.1 },
  },
  {
    id: 'kurosawa',
    pro: true,
    realName: '黒沢咲モデル',
    anonName: '門前高打点型',
    style: '門前・高打点志向',
    description: '安易に鳴かず、門前で打点を高める。リーチ・門前ツモを重く見て、勝負手は押し切る。',
    avatar: { mark: '雅', color: '#8a62c4' },
    params: { ...BASE, aggression: 1.1, defense: 1.05, openCall: 0.65, riichi: 1.1, handValue: 1.25, situationReading: 1.0, closedHand: 1.3, speed: 0.9 },
  },
]

export const PROFILE_DISCLAIMER =
  'プロ雀士モデルは、公開されている雀風や戦術解説を参考にした非公式のゲーム用AIです。本人の思考や打牌を完全に再現するものではありません。'

export function profileById(id: string | undefined): CpuProfile {
  return PROFILES.find((p) => p.id === id) ?? PROFILES[0]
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
