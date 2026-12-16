// アプリの設定（ルール以外）と保存

import type { CpuLevel } from './engine/ai'
import type { CoachMode } from './coach/scheduler'
import type { CoachCategory } from './coach/types'
import type { Policy } from './engine/analysis'
import { normalizeRules, type Rules } from './engine/rules'

export type HintMode = 'before' | 'after' | 'off'
export type Speed = 'slow' | 'normal' | 'fast'

export interface AppSettings {
  /** 打ち筋サポート: 打つ前のヒント / 打った直後の指摘 / なし */
  hintMode: HintMode
  cpuLevel: CpuLevel
  /** 手牌の下に牌の名前を表示 */
  showNames: boolean
  speed: Speed
  /** 鳴きの確認をしない（ロン以外は自動でスルー） */
  autoPassCalls: boolean
  /** 鳴き・リーチの助言を出す */
  callAdvice: boolean
  /** 自分の方針：自動／攻め（和了優先）／守り（放銃回避に専念）。助言がこの方針に合わせて変わる */
  policy: Policy
  /** 練習モード：相手の手牌を表向きで見る */
  openHands: boolean
  /** テレパシー：相手の手牌と心の声を見ながら、タップで1手ずつ進める */
  telepathy: boolean
  /** 対局画面左のボタン（牌名・手牌・狙える役・効率・テレパシー）をしまう */
  sideFabsHidden: boolean
  /** 打つ前のヒント：手牌の上の牌効率の数字（◎・有効牌の枚数）を表示する */
  showEff: boolean
  /** 学習コーチ全体のオン／オフ（オフ：判定・ポップアップ・記録・ボタンをすべて止める） */
  coachEnabled: boolean
  /** 学習コーチ：モード（normal＝通常対局：ポップアップなし） */
  coachMode: CoachMode
  /** 学習コーチ：表示しないカテゴリー */
  coachOff: CoachCategory[]
  /** 学習コーチ：ポップアップ表示中は対局を止める */
  coachPause: boolean
  /** 学習コーチ：打つ前のヒント／打った後の解説 */
  coachWhen: 'before' | 'after' | 'both'
  /** 学習コーチ：通知の頻度 */
  coachFreq: 'low' | 'normal' | 'high'
  /** 効果音 */
  se: boolean
  /** 効果音の大きさ（0〜100） */
  seVolume: number
  /** BGM */
  bgm: boolean
  bgmVolume: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  hintMode: 'before',
  cpuLevel: 'normal',
  showNames: true,
  speed: 'normal',
  autoPassCalls: false,
  callAdvice: true,
  policy: 'auto',
  openHands: false,
  telepathy: false,
  sideFabsHidden: false,
  showEff: true,
  coachEnabled: true,
  coachMode: 'intermediate',
  coachFreq: 'normal',
  coachOff: [],
  coachPause: false,
  coachWhen: 'both',
  se: true,
  seVolume: 70,
  bgm: true,
  bgmVolume: 70,
}

const KEY_SETTINGS = 'mj-practice:settings'
const KEY_RULES = 'mj-practice:rules'
const KEY_GAME = 'mj-practice:game'
const KEY_STATS = 'mj-practice:stats'

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function save(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // 保存できない環境（プライベートモードなど）でも遊べるようにする
  }
}

export const loadSettings = (): AppSettings => ({ ...DEFAULT_SETTINGS, ...(load<Partial<AppSettings>>(KEY_SETTINGS) ?? {}) })
export const saveSettings = (s: AppSettings) => save(KEY_SETTINGS, s)
export const loadRules = (): Rules => normalizeRules(load<Partial<Rules>>(KEY_RULES))
export const saveRules = (r: Rules) => save(KEY_RULES, r)
export const loadSavedGame = <T,>(): T | null => load<T>(KEY_GAME)
export const saveGame = (g: unknown) => save(KEY_GAME, g)

export interface PlayStats {
  games: number
  ranks: [number, number, number, number]
  rounds: number
  wins: number
  dealIns: number
  riichi: number
  /** 打牌の評価の累計 */
  verdicts: { best: number; good: number; soso: number; bad: number }
}

export const EMPTY_STATS: PlayStats = {
  games: 0,
  ranks: [0, 0, 0, 0],
  rounds: 0,
  wins: 0,
  dealIns: 0,
  riichi: 0,
  verdicts: { best: 0, good: 0, soso: 0, bad: 0 },
}

export const loadStats = (): PlayStats => {
  const s = load<PlayStats>(KEY_STATS)
  return s ? { ...EMPTY_STATS, ...s, verdicts: { ...EMPTY_STATS.verdicts, ...(s.verdicts ?? {}) } } : structuredClone(EMPTY_STATS)
}
export const saveStats = (s: PlayStats) => save(KEY_STATS, s)
