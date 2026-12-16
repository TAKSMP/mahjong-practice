// PushFoldEvaluator / RiichiEvaluator / PlacementEvaluator：
// 打牌候補ごとに「和了の見込み × 打点」と「放銃の見込み × 失点」を比べ、
// 全ツッパ・回し打ち・ベタオリのどれが得かを決める。
// ・値は確率ではなく、候補どうしを比べるための相対的な評価値（点数の目安）
// ・使うのは公開情報と自分の手牌だけ

import type { DiscardEval } from './analysis'
import { profileById, type CondTag, type StyleParams } from './cpuProfiles'
import { doraIndicators, isOpen, kyokuIndex, liveRemaining, ranking, visibleCounts, type GameState } from './game'
import { readOpponent, type OpponentRead } from './opponent'
import { oneShantenValue } from './expectedValue'
import { dangerAgainst, type Threat } from './safety'
import { doraFromIndicator, isDragon, isYaochu, kindOf, toCounts, type Kind } from './tiles'

export type Strategy = '積極攻撃' | '攻撃優先' | '攻守バランス' | '回し打ち' | '守備優先' | 'ベタオリ'

export interface CandidateScore {
  e: DiscardEval
  /** 和了の見込み（相対値 0〜1） */
  win: number
  /** 想定打点 */
  points: number
  /** この打牌で放銃する見込み（相対値） */
  dealIn: number
  /** 放銃したときの想定失点 */
  loss: number
  /** 総合評価（点数の目安） */
  total: number
}

export interface PushFoldDecision {
  best: CandidateScore
  scores: CandidateScore[]
  strategy: Strategy
  /** 方針の理由（説明用） */
  why: string[]
  reads: OpponentRead[]
}

const isYakuhai = (s: GameState, seat: number, k: Kind) => isDragon(k) || k === 27 + s.roundWind || k === 27 + ((seat - s.dealer + 4) % 4)

/** 雀風パラメータ（CPU でなければ標準） */
/** 雀風パラメータ（CPU でなければ標準）。牌譜から較正した条件別の補正（親・子、巡目、順位）があれば掛ける */
export function styleOf(s: GameState, seat: number): StyleParams {
  const prof = profileById(s.players[seat].cpu?.profileId)
  const cond = prof.cond
  if (!cond) return prof.params
  const tags = condTags(s, seat)
  const f = (g: keyof NonNullable<typeof cond>) => {
    const row = cond[g]
    if (!row) return 1
    let x = 1
    for (const tg of tags) x *= row[tg] ?? 1
    return x
  }
  const call = f('call')
  const riichi = f('riichi')
  const push = f('push')
  if (call === 1 && riichi === 1 && push === 1) return prof.params
  const p = prof.params
  return { ...p, openCall: p.openCall * call, earlyYakuhaiCall: p.earlyYakuhaiCall * call, distantCall: p.distantCall * call, riichi: p.riichi * riichi, riskTolerance: p.riskTolerance * push }
}

/** 条件別の補正に使う状況（牌譜の集計と同じ区切り：山の残り46枚以上＝序盤、24枚未満＝終盤） */
export function condTags(s: GameState, seat: number): CondTag[] {
  const tags: CondTag[] = [seat === s.dealer ? 'dealer' : 'child']
  const wall = liveRemaining(s)
  tags.push(wall >= 46 ? 'early' : wall >= 24 ? 'mid' : 'late')
  const sc = s.players.map((p) => p.score)
  const sorted = [...sc].sort((a, b) => b - a)
  if (sc[seat] === sorted[0] && sorted[0] > sorted[1]) tags.push('top')
  else if (sc[seat] === sorted[3] && sorted[3] < sorted[2]) tags.push('last')
  if (s.players.some((p, i) => i !== seat && p.riichi && i === s.dealer)) tags.push('vsDealer')
  return tags
}

/** 自分のツモ回数の残り（目安） */
export function drawsLeft(s: GameState): number {
  return Math.max(0, Math.floor(liveRemaining(s) / 4))
}

/** まだ見えていない牌の枚数（自分から見て） */
function unseenPool(s: GameState, seat: number): number {
  const vis = visibleCounts(s, seat).reduce((a, b) => a + b, 0)
  return Math.max(20, 136 - vis - s.players[seat].hand.length)
}

/** 手牌の打点の目安（テンパイ前）。リーチ（門前）・役牌・ドラ・タンヤオ・親から見積もる */
export function roughPoints(s: GameState, seat: number, e: DiscardEval): number {
  const p = s.players[seat]
  const after = p.hand.filter((t) => t !== e.tile)
  const kinds = after.map(kindOf)
  const counts = toCounts(after)
  const doras = doraIndicators(s).map((t) => doraFromIndicator(kindOf(t)))
  let han = 0
  const open = isOpen(p)
  if (!open) han += 1.3 // リーチ（＋ツモ・裏の期待）
  han += kinds.filter((k) => doras.includes(k)).length + after.filter((t) => s.redTiles.includes(t)).length
  han += p.melds.flatMap((m) => m.tiles).filter((t) => doras.includes(kindOf(t)) || s.redTiles.includes(t)).length
  for (let k = 27; k < 34; k++) if (counts[k] >= 2 && isYakuhai(s, seat, k)) han += counts[k] >= 3 ? 1 : 0.6
  for (const m of p.melds) if (m.type !== 'chi' && isYakuhai(s, seat, kindOf(m.tiles[0]))) han += 1
  if (kinds.filter(isYaochu).length <= 1 && p.melds.every((m) => m.tiles.every((t) => !isYaochu(kindOf(t))))) han += 0.8
  han = Math.max(1, han)
  const base = han >= 5 ? 2000 : Math.min(2000, 30 * 2 ** (han + 2))
  return Math.round(base * (seat === s.dealer ? 6 : 4) / 100) * 100
}

/** 候補ごとの和了の見込み（相対値）と想定打点 */
function attackOf(s: GameState, seat: number, e: DiscardEval, riichi: boolean): { win: number; points: number } {
  const d = drawsLeft(s)
  const U = unseenPool(s, seat)
  // 1巡あたり：自分のツモ＋他家からの出和了（ほかの3人の打牌の一部）で和了れる見込み
  const perTurn = (waits: number) => Math.min(0.9, (waits / U) * (riichi ? 1.9 : 2.4))
  const reach = (waits: number, turns: number) => 1 - Math.pow(1 - perTurn(waits), Math.max(0, turns))
  // 他家も和了に向かうので、局が続く見込みで割り引く
  const compete = 0.7
  if (e.shanten === 0) {
    const waits = isOpen(s.players[seat]) || !riichi ? e.yakuWaitTotal : e.ukeireTotal
    const pts = e.waits.length
      ? e.waits.reduce((a, w) => a + w.remaining * (riichi ? w.riichiPoints * 1.15 : w.damaPoints), 0) / Math.max(1, e.waits.reduce((a, w) => a + w.remaining, 0))
      : 0
    return { win: reach(waits, d) * compete, points: pts }
  }
  if (e.shanten === 1) {
    // 高度な期待値計算：有効牌ごとのテンパイ形を点数計算した打点（役のないテンパイは和了れる割合を下げる）
    const ev = oneShantenValue(s, seat, e, riichi)
    const toTenpai = 1 - Math.pow(1 - e.ukeireTotal / U, d)
    const waits = ev && ev.waits > 0 ? ev.waits : e.quality?.avgWaits ?? 5
    const good = e.quality?.goodTenpaiRate ?? 0.5
    // テンパイまでにかかる巡目のぶん、和了までの残りが減る
    const turnsAfter = Math.max(0, d - Math.min(d, U / Math.max(1, e.ukeireTotal)))
    const yaku = ev ? ev.yakuRate : 1
    const pts = ev && ev.points > 0 ? ev.points : roughPoints(s, seat, e)
    return { win: toTenpai * yaku * reach(waits * (0.8 + 0.3 * good), turnsAfter) * compete, points: pts }
  }
  const pts = roughPoints(s, seat, e)
  const spread = e.quality?.nextUkeire ?? e.ukeireTotal
  const f = e.shanten === 2 ? 0.25 : 0.07
  return { win: Math.min(0.25, f * (e.ukeireTotal / 20) * (0.6 + spread / 60) * Math.min(1, d / 12)), points: pts }
}

/** 着順の価値（ウマ）。点数 1000 点 ＝ 1 として返す */
function placementValue(s: GameState, scores: number[]): number[] {
  const order = ranking(s, scores)
  const uma = [s.rules.uma[1], s.rules.uma[0], -s.rules.uma[0], -s.rules.uma[1]]
  const v = [0, 0, 0, 0]
  order.forEach((seat, i) => (v[seat] = uma[i]))
  return v
}

/** 残り局数（オーラスほど着順の重みが増える） */
function roundsLeft(s: GameState): number {
  const total = s.rules.length === 'tonpuu' ? 4 : 8
  const played = s.roundWind * 4 + kyokuIndex(s)
  return Math.max(0, total - 1 - played)
}

/** 自分が和了・放銃したときの得点の価値（点数＋着順の変化。終盤ほど着順を重く見る） */
function valueOfDelta(s: GameState, seat: number, delta: number, from: number | null, style: StyleParams): number {
  const scores = s.players.map((p) => p.score)
  const before = placementValue(s, scores)[seat]
  const after = scores.slice()
  after[seat] += delta
  if (from !== null) after[from] -= delta
  else for (let i = 0; i < 4; i++) if (i !== seat) after[i] -= delta / 3
  const placeDelta = (placementValue(s, after)[seat] - before) * 1000
  const left = roundsLeft(s)
  const w = (left === 0 ? 1.0 : left === 1 ? 0.5 : left <= 3 ? 0.25 : 0.1) * style.placementPriority
  return delta + placeDelta * w
}

/**
 * 打牌候補を総合評価し、押し引きの方針を決める。
 * total ＝ 和了見込み×打点の価値 − Σ（相手ごとの放銃見込み×失点の価値）×今後も危険牌を切る回数
 */
export function decidePushFold(s: GameState, seat: number, evals: DiscardEval[], threatsList: Threat[], opts: { riichiPlanned?: boolean } = {}): PushFoldDecision {
  const style = styleOf(s, seat)
  const p = s.players[seat]
  const legal = evals.filter((e) => !e.forbidden)
  const pool = legal.length ? legal : evals
  const reads = threatsList.map((t) => readOpponent(s, t.seat))
  const anyRiichi = threatsList.some((t) => t.reason === 'riichi')
  const scores: CandidateScore[] = pool.map((e) => {
    const closed = !isOpen(p)
    const riichi = opts.riichiPlanned ?? (closed && e.shanten === 0)
    const a = attackOf(s, seat, e, riichi)
    let dealIn = 0
    let lossTerm = 0
    let loss = 0
    threatsList.forEach((t, i) => {
      const d = dangerAgainst(s, seat, e.kind, t.seat)
      const r = reads[i]
      // 危険度スコア（0〜100）を、放銃の見込みの目安に直す（テンパイしていそうな度合いで割り引く）
      const q = (d.score / 100) * 0.22 * r.tenpai
      const L = (t.seat === s.dealer ? 7700 : 5200) * (1 + 0.8 * r.value)
      dealIn += q
      loss = Math.max(loss, L)
      // リーチしていない相手（鳴き・ダマの推定）は、安手や降りもあるので半分に見る
      lossTerm += q * -valueOfDelta(s, seat, -L, t.seat, style) * (t.reason === 'riichi' ? 1 : Math.max(0.15, (style.defense - 1) * 2.5))
    })
    // 押すなら、テンパイ・和了までに危険牌をあと何枚か切ることになる
    const futurePushes = e.shanten === 0 ? 1.0 : e.shanten === 1 ? 1.6 : 2.4
    // 雀風：差が小さい値（1.0〜1.3）でも行動に表れるよう、2乗で効かせる
    const attackW = style.aggression ** 2 * (seat === s.dealer ? style.dealerPriority ** 2 : 1)
    const gain = a.win * valueOfDelta(s, seat, a.points * style.handValue, null, style) * attackW
    // 守りの価値：安全牌で降りても、他家の和了で失うことはある（横移動は 0 とみなす）
    const risk = (lossTerm * futurePushes * style.defense ** 2) / Math.max(0.6, style.riskTolerance) ** 1.5
    // 終盤の形式テンパイ：流局時のテンパイ料（ノーテン罰符）の分だけ価値がある
    const dl = drawsLeft(s)
    const tenpaiFee = e.shanten === 0 && dl <= 3 ? 1500 * (1 - a.win) * style.lateGameTenpai : 0
    // e.value（牌効率）は、シャンテンを戻す損（1シャンテン≒3000点相当）として足す
    const total = gain + tenpaiFee - (anyRiichi || dealIn > 0 ? risk : 0) + e.value * 0.3
    return { e, win: a.win, points: a.points, dealIn, loss, total }
  })
  scores.sort((a, b) => b.total - a.total)
  const best = scores[0]
  const attackBest = scores.slice().sort((a, b) => b.e.value - a.e.value)[0]
  const safest = scores.slice().sort((a, b) => a.dealIn - b.dealIn || b.total - a.total)[0]
  // 方針の名前
  let strategy: Strategy
  const why: string[] = []
  const minDeal = Math.min(...scores.map((x) => x.dealIn))
  if (threatsList.length === 0) {
    strategy = best.e.shanten <= 1 ? '積極攻撃' : '攻撃優先'
    why.push('他家に目立った脅威がないので、手を進めることを最優先にします。')
  } else if (best.dealIn <= minDeal + 0.002 && best.e.shanten > attackBest.e.shanten) {
    strategy = 'ベタオリ'
    why.push('手が遠いか安いわりに、押すと危険な牌を何枚も切ることになるので、降りるほうが得です。')
  } else if (best.dealIn <= minDeal + 0.002 && best.e.shanten >= 2) {
    strategy = '守備優先'
    why.push('手がまだ遠いので、安全な牌を切りながら様子を見ます（手を進める牌と安全な牌が同じなら、それを選びます）。')
  } else if (best.e === attackBest.e) {
    strategy = best.dealIn > 0.04 ? '積極攻撃' : '攻撃優先'
    why.push(`和了の見込み×打点（${best.points}点前後）が、放銃の危険を上回ると判断しました。`)
  } else if (best.e.shanten === attackBest.e.shanten) {
    strategy = '回し打ち'
    why.push('手の形は保ちつつ、より安全な牌を選びます。')
  } else if (best.e === safest.e) {
    strategy = '守備優先'
    why.push('今は危険を避けることを優先し、安全な牌を切ります。')
  } else {
    strategy = '攻守バランス'
    why.push('攻めと守りの両方を少しずつ取る選択です。')
  }
  if (roundsLeft(s) === 0) why.push('オーラスなので、点数より最終順位が変わるかどうかを重く見ています。')
  return { best, scores, strategy, why, reads }
}

/** リーチかダマか（テンパイ・門前のとき） */
export function riichiOrDama(s: GameState, seat: number, e: DiscardEval, threatsList: Threat[]): { riichi: boolean; why: string } {
  const style = styleOf(s, seat)
  const p = s.players[seat]
  if (p.score < 1000) return { riichi: false, why: '持ち点が1000点未満でリーチできない' }
  const r = attackOf(s, seat, e, true)
  const d = attackOf(s, seat, e, false)
  const anyRiichi = threatsList.some((t) => t.reason === 'riichi')
  // リーチ：打点は上がる（＋一発・裏ドラ・門前ツモの期待）が、出和了りは減り、降りられなくなる。供託 1000 点もかかる
  const mult = r.points < 3900 ? 1.6 : 1.3
  const evR = r.win * valueOfDelta(s, seat, r.points * mult, null, style) * style.riichi - (1 - r.win) * 600 - (anyRiichi ? 300 * style.defense : 0)
  const evD = d.win * valueOfDelta(s, seat, d.points, null, style) * style.dama
  if (d.points <= 0) return { riichi: true, why: '役がないので、リーチして和了りの形を作ります。' }
  if (evR >= evD) return { riichi: true, why: `リーチで打点が上がる（約${r.points}点）ほうが得です。` }
  return { riichi: false, why: `ダマでも約${d.points}点あるので、出和了りしやすいダマを選びます。` }
}

/** 鳴くかどうかの評価（鳴いた後のシャンテン・役・打点の変化） */
export function callWorth(
  s: GameState,
  seat: number,
  info: { shBefore: number; shAfter: number; yakuOk: boolean; yakuhai: boolean; doraInCall: number; closedValue: number },
): boolean {
  const style = styleOf(s, seat)
  const p = s.players[seat]
  if (!info.yakuOk) return false
  if (info.shAfter >= info.shBefore && !info.yakuhai) return false
  const d = drawsLeft(s)
  // 役牌・ドラのポンは打点を確保できるので、早い段階から鳴く価値が高い
  let score = (info.shBefore - info.shAfter) * 1.0 + (info.yakuhai ? 0.8 : 0) + info.doraInCall * 0.4
  // 門前で高い手（リーチで満貫が見えるなど）なら、鳴かない価値が高い
  if (!isOpen(p)) score -= (info.closedValue >= 7700 ? 1.2 : info.closedValue >= 5200 ? 0.6 : 0.2) * style.closedHand
  // 終盤ほど速度が大事
  if (d <= 6) score += 0.4
  if (seat === s.dealer) score += 0.2 * style.dealerPriority
  // 鳴きの傾向（牌譜から較正）：役牌の1鳴き・遠鳴きは、それぞれの係数だけを使う（二重に掛けない）
  // 場面に合う係数を1つだけ選ぶ（門前の役牌ポン→役牌1鳴き、2シャンテン以上の役牌以外→遠鳴き、それ以外→副露全体）
  const tendency = info.yakuhai && !isOpen(p) ? style.earlyYakuhaiCall : !info.yakuhai && info.shBefore >= 2 ? style.distantCall : style.openCall
  score *= tendency * style.speed
  return score >= 0.7
}

/**
 * 雀風による選び分け（脅威がないとき）。牌効率がほぼ同じ候補（同じシャンテン・評価差 1.5 枚分以内）の中だけで、
 * 打点重視・安全牌の保持・牌効率／速度重視などの好みを反映する。明らかな悪手は選ばない。
 */
export function styleRefine(s: GameState, seat: number, legal: DiscardEval[]): DiscardEval {
  const style = styleOf(s, seat)
  const sorted = legal.slice().sort((a, b) => b.value - a.value)
  const top = sorted[0]
  const near = sorted.filter((e) => e.shanten === top.shanten && top.value - e.value <= 150)
  // シャンテン戻し：イーシャンテンでも愚形が残りやすいとき、序盤なら一歩戻して良形・高打点を目指す（傾向が強い雀風ほど選ぶ）
  if (top.shanten === 1 && (top.quality?.goodTenpaiRate ?? 1) < 0.35 && s.players[seat].discards.length < 7 && style.shantenBack > 1) {
    const back = sorted.find((e) => e.shanten === 2 && e.ukeireTotal >= top.ukeireTotal * (2.2 / style.shantenBack ** 2))
    if (back) return back
  }
  if (near.length <= 1) return top
  const vis = visibleCounts(s, seat)
  const pts = near.map((e) => roughPoints(s, seat, e))
  const avgPts = pts.reduce((a, b) => a + b, 0) / pts.length
  let best = top
  let bestScore = -Infinity
  near.forEach((e, i) => {
    const safeTile = e.kind >= 27 && vis[e.kind] >= 1
    const score =
      e.value +
      (style.handValue - 1) * 0.25 * (pts[i] - avgPts) + // 打点が高く残る打牌を好む
      (style.safeTileRetention - 1) * (safeTile ? -400 : 0) + // 安全牌を手に残す
      ((style.tileEfficiency + style.speed) / 2 - 1) * e.ukeireTotal * 40 + // 受け入れの広さを好む
      (style.handFlexibility - 1) * (e.quality?.goodTenpaiRate ?? 0.5) * 300 + // 良形になりやすい形を好む
      (style.sevenPairsBias - 1) * pairsKept(s, seat, e) * 150 + // 七対子の傾向：対子を多く残す
      (style.allTripletsBias - 1) * pairsKept(s, seat, e) * 80 // 対々和の傾向（仮説）
    if (score > bestScore) {
      bestScore = score
      best = e
    }
  })
  return best
}

/** その牌を切った後に残る対子の数（門前で4組以上あるときだけ数える） */
function pairsKept(s: GameState, seat: number, e: DiscardEval): number {
  const p = s.players[seat]
  if (isOpen(p)) return 0
  const c = toCounts(p.hand.filter((t) => t !== e.tile))
  const pairs = c.filter((n) => n >= 2).length
  return pairs >= 4 ? pairs : 0
}
