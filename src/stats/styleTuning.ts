// 雀風の調整の提案：このアプリでの CPU戦績を、牌譜から較正した傾向（係数）と比べて、係数をどちらへ動かすとよいかを示す。
// ・比べるのは「他の CPU の平均に対する倍率」どうし（アプリの副露率そのものと、プロ本人の副露率は比べない）
// ・アプリの成績は、あなたの打ち方や同卓の相手にも左右されるので、提案は小さめ（1回に最大15%）にする

import { baseProfileById, PARAM_MAX, PARAM_MIN, profileById, type StyleParams } from '../engine/cpuProfiles'
import type { CpuStatsStore, StatRec } from './cpuStats'

/** 調整画面で動かせる係数 */
export const TUNE_KEYS: { key: keyof StyleParams; label: string; desc: string }[] = [
  { key: 'openCall', label: '副露', desc: '評価が近いとき、鳴く方を選ぶ傾向' },
  { key: 'earlyYakuhaiCall', label: '役牌の仕掛け', desc: '役牌の1鳴き（ポン）を選ぶ傾向' },
  { key: 'distantCall', label: '遠鳴き', desc: '2シャンテン以上からの鳴き' },
  { key: 'riichi', label: 'リーチ', desc: 'テンパイしたときにリーチを選ぶ傾向' },
  { key: 'dama', label: 'ダマ', desc: 'テンパイしたときにダマを選ぶ傾向' },
  { key: 'riskTolerance', label: '押し', desc: 'リーチに対して危険な牌を押す傾向' },
  { key: 'aggression', label: '攻撃', desc: '和了の見込み×打点を重く見る度合い' },
  { key: 'defense', label: '守備', desc: '放銃の危険を重く見る度合い' },
]

type Metric = 'openPct' | 'riichiPct' | 'dealPct'
/** 戦績で確かめられる係数（戦績の指標と対応） */
const MEASURED: { key: keyof StyleParams; metric: Metric; label: string }[] = [
  { key: 'openCall', metric: 'openPct', label: '副露率' },
  { key: 'riichi', metric: 'riichiPct', label: 'リーチ率' },
  { key: 'riskTolerance', metric: 'dealPct', label: '放銃率' },
]

export const MIN_GAMES = 20
export const MIN_ROUNDS = 100
const MIN_GROUP_ROUNDS = 300
const MAX_STEP = 0.15

export interface Suggestion {
  key: keyof StyleParams
  label: string
  /** この端末で、他の CPU の平均に対する倍率 */
  appRatio: number
  /** 牌譜から較正した係数（平均＝1.0） */
  target: number
  current: number
  proposed: number
  text: string
}

export interface TuningAdvice {
  ready: boolean
  /** 提案できない理由・注意 */
  note: string
  items: Suggestion[]
}

const r2 = (x: number) => Math.round(x * 100) / 100
const r3 = (x: number) => Math.round(x * 1000) / 1000

function rateOf(rs: StatRec[], m: Metric): number | null {
  const rounds = rs.reduce((a, r) => a + r.rounds, 0)
  if (!rounds) return null
  const n = rs.reduce((a, r) => a + (m === 'openPct' ? r.open : m === 'riichiPct' ? r.riichi : r.dealIns), 0)
  return n / rounds
}

export function suggestTuning(id: string, store: CpuStatsStore): TuningAdvice {
  const base = baseProfileById(id)
  const cur = profileById(id)
  if (!base.pro) return { ready: false, note: '標準AIは学習の基準なので、調整できません。', items: [] }
  const mine = store.models[id]
  if (!mine || mine.games < MIN_GAMES || mine.rounds < MIN_ROUNDS) {
    return { ready: false, note: `戦績からの提案には、このモデルとの対局が${MIN_GAMES}対局・${MIN_ROUNDS}局以上必要です（今は${mine?.games ?? 0}対局・${mine?.rounds ?? 0}局）。それまでは手動で調整できます。`, items: [] }
  }
  // 比べる相手：このモデル以外の CPU（標準AIを含む）で、50局以上の記録があるもの
  const group = Object.entries(store.models)
    .filter(([k, r]) => k !== id && r.rounds >= 50)
    .map(([, r]) => r)
  if (group.reduce((a, r) => a + r.rounds, 0) < MIN_GROUP_ROUNDS) {
    return { ready: false, note: `比べる相手（ほかのCPU）の記録が、まだ${MIN_GROUP_ROUNDS}局に足りません。いろいろなモデルと対局すると提案できるようになります。`, items: [] }
  }
  const items: Suggestion[] = []
  for (const m of MEASURED) {
    const a = rateOf([mine], m.metric)
    const g = rateOf(group, m.metric)
    if (a === null || g === null || g <= 0) continue
    const appRatio = a / g
    const target = base.params[m.key]
    const current = cur.params[m.key]
    // 倍率が狙いと12%以上ずれているときだけ提案する
    if (Math.abs(appRatio - target) / target < 0.12) continue
    const step = Math.max(1 - MAX_STEP, Math.min(1 + MAX_STEP, (target / Math.max(0.05, appRatio)) ** 0.6))
    const proposed = r3(Math.max(PARAM_MIN, Math.min(PARAM_MAX, current * step)))
    if (Math.abs(proposed - current) < 0.01) continue
    const up = proposed > current
    items.push({
      key: m.key,
      label: m.label,
      appRatio: r2(appRatio),
      target: r2(target),
      current: r2(current),
      proposed,
      text: `この端末での${m.label}は、ほかのCPUの平均の${r2(appRatio)}倍。牌譜の傾向（係数${r2(target)}）より${appRatio > target ? '強く' : '弱く'}出ているので、係数を${r2(current)}→${r2(proposed)}に${up ? '上げる' : '下げる'}提案です。`,
    })
  }
  return {
    ready: true,
    note: items.length
      ? `このモデルの${mine.games}対局（${mine.rounds}局）の記録から提案しています。戦績はあなたの打ち方や同卓の相手にも左右されるため、1回の変更は小さめです。`
      : `このモデルの${mine.games}対局の記録では、副露・リーチ・放銃の傾向は牌譜の傾向に近く、調整の提案はありません。`,
    items,
  }
}
