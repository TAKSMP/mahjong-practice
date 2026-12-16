// 対局前の CPU 設定（上家・対面・下家）。localStorage に保存し、次回の対局で復元する。

import type { CpuLevel } from './engine/ai'
import { PROFILES, profileById, profileLabel } from './engine/cpuProfiles'
import type { CpuIdentity } from './engine/game'
import { defaultAvatarById, drawAvatars } from './defaultAvatars'

export const CPU_SETUP_VERSION = 1
const KEY = 'mj-practice:cpu-setup'
const LAST_KEY = 'mj-practice:cpu-setup-last'

/** 席番号（1＝下家・2＝対面・3＝上家）。東南西北の風は局ごとに変わるので別に管理する */
export type CpuSeat = 1 | 2 | 3
export const CPU_SEATS: CpuSeat[] = [3, 2, 1] // 画面の左から：上家・対面・下家
export const SEAT_LABEL: Record<CpuSeat, string> = { 1: '下家（右）', 2: '対面（正面）', 3: '上家（左）' }

export const ICONS = ['', '🀄', '🐉', '🦊', '🐼', '🌸', '⚡', '🐯', '🦉', '🍵'] as const

export interface CpuSeatSetup {
  profileId: string
  level: CpuLevel
  /** 自由に付ける表示名（空ならキャラクター名） */
  customName: string
  /** アイコン（空ならキャラクターのアバター） */
  icon: string
}

export interface CpuSetup {
  version: number
  /** プロ雀士モデルを実名で表示する（使用許諾を確認するまでは匿名名が既定） */
  realNames: boolean
  seats: Record<CpuSeat, CpuSeatSetup>
}

export function defaultSeat(level: CpuLevel = 'normal'): CpuSeatSetup {
  return { profileId: 'standard', level, customName: '', icon: '' }
}

export function defaultSetup(level: CpuLevel = 'normal'): CpuSetup {
  return { version: CPU_SETUP_VERSION, realNames: true, seats: { 1: defaultSeat(level), 2: defaultSeat(level), 3: defaultSeat(level) } }
}

const LEVELS: CpuLevel[] = ['weak', 'normal', 'strong']

/** 保存データを検証して、足りない・おかしい所は既定値で補う */
export function normalizeSetup(raw: unknown, fallbackLevel: CpuLevel = 'normal'): CpuSetup {
  const base = defaultSetup(fallbackLevel)
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<CpuSetup>
  // プロ雀士モデルは実名表記のみ（匿名表記は廃止）
  const out: CpuSetup = { version: CPU_SETUP_VERSION, realNames: true, seats: { ...base.seats } }
  for (const seat of [1, 2, 3] as CpuSeat[]) {
    const s = (r.seats as Record<string, Partial<CpuSeatSetup>> | undefined)?.[seat]
    if (!s || typeof s !== 'object') continue
    // 以前のID（okada など）も今のIDに読み替える。知らないIDは標準AIに戻す
    const prof = profileById(s.profileId)
    const level = LEVELS.includes(s.level as CpuLevel) ? (s.level as CpuLevel) : fallbackLevel
    out.seats[seat] = {
      profileId: prof.id,
      // プロ雀士モデルは強さ固定（つよい）
      level: prof.pro ? 'strong' : level,
      customName: typeof s.customName === 'string' ? s.customName.slice(0, 12) : '',
      icon: typeof s.icon === 'string' && (ICONS as readonly string[]).includes(s.icon) ? s.icon : '',
    }
  }
  return out
}

function read(key: string, fallbackLevel: CpuLevel): CpuSetup | null {
  try {
    const t = localStorage.getItem(key)
    return t ? normalizeSetup(JSON.parse(t), fallbackLevel) : null
  } catch {
    return null
  }
}

export function loadSetup(fallbackLevel: CpuLevel = 'normal'): CpuSetup {
  return read(KEY, fallbackLevel) ?? defaultSetup(fallbackLevel)
}
export function saveSetup(s: CpuSetup) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* 保存できなくても対局はできる */
  }
}
/** 前回の対局で使った設定 */
export function loadLastSetup(fallbackLevel: CpuLevel = 'normal'): CpuSetup | null {
  return read(LAST_KEY, fallbackLevel)
}
export function saveLastSetup(s: CpuSetup) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(s))
  } catch {
    /* noop */
  }
}

/** 席の設定を変更（プロ雀士モデルなら強さを「つよい」に固定する） */
export function withProfile(seat: CpuSeatSetup, profileId: string): CpuSeatSetup {
  const p = profileById(profileId)
  return { ...seat, profileId: p.id, level: p.pro ? 'strong' : seat.level }
}
export function withLevel(seat: CpuSeatSetup, level: CpuLevel): CpuSeatSetup {
  return profileById(seat.profileId).pro ? seat : { ...seat, level }
}

const pick = <T,>(a: T[], rnd: () => number) => a[Math.floor(rnd() * a.length)]

export type Preset = 'allWeak' | 'allNormal' | 'allStrong' | 'proRandom' | 'allRandom' | 'last' | 'reset'

/** 一括設定。全員よわい／ふつうは、キャラ特性なし（標準AI）にしてから適用する */
export function applyPreset(cur: CpuSetup, preset: Preset, rnd: () => number = Math.random): CpuSetup {
  const next: CpuSetup = { ...cur, seats: { ...cur.seats } }
  const each = (f: (s: CpuSeatSetup) => CpuSeatSetup) => {
    for (const seat of [1, 2, 3] as CpuSeat[]) next.seats[seat] = f(next.seats[seat])
  }
  const pros = PROFILES.filter((p) => p.pro)
  switch (preset) {
    case 'allWeak':
    case 'allNormal':
    case 'allStrong': {
      const level: CpuLevel = preset === 'allWeak' ? 'weak' : preset === 'allNormal' ? 'normal' : 'strong'
      // つよいはプロ雀士モデルのままでもよい。よわい・ふつうは標準AIへ
      each((s) => (level === 'strong' ? { ...s, level } : { ...s, profileId: 'standard', level }))
      return next
    }
    case 'proRandom':
      each((s) => withProfile(s, pick(pros, rnd).id))
      return next
    case 'allRandom':
      each((s) => {
        const p = pick(PROFILES, rnd)
        return p.pro ? withProfile(s, p.id) : { ...s, profileId: p.id, level: pick(LEVELS, rnd) }
      })
      return next
    case 'last':
      return loadLastSetup() ?? next
    case 'reset':
      return { ...defaultSetup('normal'), realNames: cur.realNames }
  }
}

/** 対局に渡す CPU の名前・アイコン・強さ（風とは別に、席ごとに持つ） */
export function toIdentity(setup: CpuSetup, seat: CpuSeat, avatars?: SeatAvatars): CpuIdentity {
  const s = setup.seats[seat]
  const p = profileById(s.profileId)
  const name = s.customName.trim() || profileLabel(p, setup.realNames)
  const avatarId = !p.pro && !s.icon ? avatars?.[seat] : undefined
  return { profileId: p.id, level: p.pro ? 'strong' : s.level, name, icon: s.icon || p.avatar.mark, color: p.avatar.color, pro: p.pro, real: p.pro && setup.realNames && !s.icon, avatarId }
}

const LEVEL_JP: Record<CpuLevel, string> = { weak: 'よわい', normal: 'ふつう', strong: 'つよい' }
export function levelJp(l: CpuLevel) {
  return LEVEL_JP[l]
}

/** タイトル画面などに出す短い要約 */
export function setupSummary(setup: CpuSetup): string {
  return CPU_SEATS.map((seat) => {
    const id = toIdentity(setup, seat)
    return id.pro ? id.name : `${id.name}・${levelJp(id.level)}`
  }).join(' ／ ')
}

/** 対戦卓のプリセット（左から 上家・対面・下家） */
export const TABLE_PRESETS: { name: string; note: string; ids: [string, string, string] | null }[] = [
  { name: '攻撃卓', note: '押しとリーチの強い3人', ids: ['sasaki_hisato', 'suzuki_yu', 'setokuma_naoki'] },
  { name: '速攻卓', note: '鳴きの多い3人', ids: ['kobayashi_go', 'sonoda_ken', 'watanabe_futoshi'] },
  { name: '門前高打点卓', note: '鳴かずに高く作る3人', ids: ['kurosawa_saki', 'kondo_seiichi', 'kayomori_sayaka'] },
  { name: '分析卓', note: '局面判断を重視する3人', ids: ['ooi_takaharu', 'hori_shingo', 'shibukawa_nanba'] },
  { name: '変則卓', note: '手組みが独特な3人', ids: ['suzuki_taro', 'tsuchida_kosho', 'nikaido_rumi'] },
  { name: 'ランダム卓', note: 'プロ雀士モデルから3人', ids: null },
]

export function applyTablePreset(cur: CpuSetup, idx: number, rnd: () => number = Math.random): CpuSetup {
  const t = TABLE_PRESETS[idx]
  if (!t.ids) return applyPreset(cur, 'proRandom', rnd)
  const next: CpuSetup = { ...cur, seats: { ...cur.seats } }
  CPU_SEATS.forEach((seat, i) => (next.seats[seat] = withProfile(next.seats[seat], t.ids![i])))
  return next
}

const FAV_KEY = 'mj-practice:cpu-fav'
export function loadFavorites(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
export function saveFavorites(ids: string[]) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(ids))
  } catch {
    /* noop */
  }
}

/** 標準CPUの見た目の割り当て（席ごと）。3席に別々のキャラクターを引いておき、標準CPUの席だけが使う */
export type SeatAvatars = Record<CpuSeat, string>
export function drawSeatAvatars(rnd: () => number = Math.random): SeatAvatars {
  const [a, b, c] = drawAvatars(3, rnd)
  return { 1: a, 2: b, 3: c }
}
export function avatarName(id: string | undefined): string | undefined {
  return defaultAvatarById(id)?.name
}
