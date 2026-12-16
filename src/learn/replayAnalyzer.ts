// ReplayAnalyzer：牌譜検討のための記録と評価。
// ・打牌・鳴き・リーチの判断を、その時点で見えていた情報だけで記録する（結果では評価しない）
// ・終局後に、8項目（牌効率・攻撃・守備・押し引き・鳴き・リーチ・打点・着順）の評価と、重要局面の一覧を作る
// ・押し引きのミスは「何切る」の再出題用に局面を保存する

import { takeSnap, type Snap } from './snapshot'
import { evaluateDiscards, type DiscardEval } from '../engine/analysis'
import { callAdvice } from '../engine/advisor'
import { displayName, isOpen, type CallAction, type CallOptions, type GameState } from '../engine/game'
import { decidePushFold, riichiOrDama, type CandidateScore, type Strategy } from '../engine/pushFold'
import { dangerAgainst, threats, type Threat } from '../engine/safety'
import { kindLabel, kindOf, type Kind, type Tile } from '../engine/tiles'
import { buildView } from '../coach/view'
import { add, handCands, myRankIn, rankIn, scoresOf, winOutcome } from '../coach/standing'
import type { MistakeRecord } from '../coach/store'

// ---------------------------------------------------------------- 記録

export type PfKind = 'pushTooMuch' | 'foldTooMuch' | 'ok'

/** 打牌1回ぶんの判断材料（ReportDecision に付ける） */
export interface DecisionMeta {
  /** リーチを受けていたか */
  threat: boolean
  /** AI の方針（リーチを受けているときだけ） */
  strategy?: Strategy
  pf?: PfKind
  /** 選んだ牌・最も安全な牌の放銃の見込み（相対値） */
  dealIn?: number
  minDeal?: number
  /** 選んだ牌・牌効率で最善の牌のシャンテン数 */
  sh: number
  bestSh: number
  /** 同じシャンテン数の候補の中で、打点の見込みがどれだけ残ったか（0〜1）。比べられないときは無し */
  valueRatio?: number
  /** 下げた打点の目安（点） */
  valueLoss?: number
  /** リーチできる牌を切ったとき：リーチしたか・AI の判断 */
  riichi?: { chosen: boolean; rec: boolean; why: string }
  /** そのときの場の状況（タップで振り返る用。古い記録にはない） */
  snap?: Snap
}

/** 鳴きの判断（鳴ける牌が出たとき） */
export interface CallEvent {
  t: 'call'
  /** 局の中で何打目のあとか（自分の打牌の数） */
  turn: number
  tile: Kind
  from: string
  chosen: CallAction['type']
  rec: CallAction['type']
  lines: string[]
  snap?: Snap
}

/** オーラスの条件（局の開始時） */
export interface AllLastEvent {
  t: 'allLast'
  rank: number
  score: number
  /** 条件の説明（1行ずつ） */
  lines: string[]
}

export type RoundEvent = CallEvent | AllLastEvent

export interface PfNote {
  kind: PfKind
  text: string
}

const round3 = (x: number) => Math.round(x * 1000) / 1000
const ATTACK: Strategy[] = ['積極攻撃', '攻撃優先']
const FOLD: Strategy[] = ['ベタオリ', '守備優先']

export interface DiscardAnalysis {
  meta: DecisionMeta
  note: PfNote | null
  /** 押し引きのミスのとき、何切るの再出題用の局面 */
  drill: MistakeRecord | null
}

/**
 * 打牌する「前」の状態で呼ぶ。
 * canRiichi：この牌を切ってリーチできたか（リーチ宣言の有無は riichi）
 */
export function analyzeDiscard(s: GameState, tile: Tile, riichi: boolean, canRiichi: boolean): DiscardAnalysis | null {
  const me = s.players[0]
  if (me.riichi) return null
  const k = kindOf(tile)
  const riichiThreats = threats(s, 0).filter((t) => t.reason === 'riichi')
  const evals = evaluateDiscards(s, 0, riichiThreats.length > 0, 'auto', 1)
  const legal = evals.filter((e) => !e.forbidden)
  const chosenE = evals.find((e) => e.kind === k)
  if (!chosenE || !legal.length) return null
  const effBest = legal.slice().sort((a, b) => b.value - a.value)[0]
  const meta: DecisionMeta = { threat: riichiThreats.length > 0, sh: chosenE.shanten, bestSh: effBest.shanten, snap: takeSnap(s) }

  // 打点：シャンテン数が最善と同じ候補どうしで、打点の見込みを比べる（遠い手は比べない）
  const pf = decidePushFold(s, 0, evals, riichiThreats)
  const chosenS = pf.scores.find((x) => x.e.kind === k)
  if (chosenS && chosenE.shanten <= 1 && chosenE.shanten === effBest.shanten) {
    const same = pf.scores.filter((x) => x.e.shanten === chosenE.shanten)
    const maxPts = Math.max(...same.map((x) => x.points))
    if (maxPts >= 2000) {
      meta.valueRatio = round3(Math.min(1, chosenS.points / maxPts))
      meta.valueLoss = Math.max(0, Math.round((maxPts - chosenS.points) / 100) * 100)
    }
  }

  // リーチ・ダマ
  if (canRiichi && chosenE.shanten === 0 && !isOpen(me)) {
    const rd = riichiOrDama(s, 0, chosenE, riichiThreats)
    meta.riichi = { chosen: riichi, rec: rd.riichi, why: rd.why }
  }

  let note: PfNote | null = null
  let drill: MistakeRecord | null = null
  if (riichiThreats.length && chosenS) {
    meta.strategy = pf.strategy
    meta.dealIn = round3(chosenS.dealIn)
    meta.minDeal = round3(Math.min(...pf.scores.map((x) => x.dealIn)))
    note = pushFoldNote(s, pf.strategy, pf.why, pf.best, chosenS, riichiThreats)
    meta.pf = note.kind
    if (note.kind !== 'ok') drill = pushFoldDrill(s, tile, note, pf.strategy, pf.best, pf.scores, riichiThreats)
  }
  return { meta, note, drill }
}

function pushFoldNote(s: GameState, strategy: Strategy, why: string[], best: CandidateScore, chosen: CandidateScore, riichi: Threat[]): PfNote {
  const k = chosen.e.kind
  const who = riichi.map((t) => displayName(s, t.seat)).join('・')
  if (FOLD.includes(strategy) && chosen.dealIn > best.dealIn + 0.03) {
    return {
      kind: 'pushTooMuch',
      text: `【押し引き】${who}のリーチに対して、AIの判断は「${strategy}」でした。${kindLabel(k)}は危険度が高く、${chosen.e.shanten >= 2 ? `手がまだ遠く（${chosen.e.shanten}シャンテン）和了の見込みが小さいわりに` : `和了れたときの打点（約${Math.round(chosen.points / 100) * 100}点）に比べて`}押しすぎです。${kindLabel(best.e.kind)}なら放銃の危険がより小さくなります。`,
    }
  }
  if (ATTACK.includes(strategy) && chosen.e.shanten > best.e.shanten && chosen.dealIn < best.dealIn) {
    return { kind: 'foldTooMuch', text: `【押し引き】AIの判断は「${strategy}」でした。この手は押す価値がある（${why[0] ?? ''}）のに、${kindLabel(k)}で手を崩して降りています。降りすぎかもしれません。` }
  }
  return { kind: 'ok', text: `【押し引き】${who}のリーチに対するAIの判断は「${strategy}」。あなたの選択はそれに沿っています。` }
}

/** 押し引きの局面を、何切る問題として保存する形にする */
function pushFoldDrill(s: GameState, tile: Tile, note: PfNote, strategy: Strategy, best: CandidateScore, scores: CandidateScore[], riichi: Threat[]): MistakeRecord {
  const v = buildView(s)
  const k = kindOf(tile)
  // 正解にする牌：押しすぎなら「最善と同じくらい安全な牌」、降りすぎなら「最善と同じく手を進められて、評価が近い牌」
  const okKinds = new Set<number>([best.e.kind])
  for (const x of scores) {
    if (note.kind === 'pushTooMuch' && x.dealIn <= best.dealIn + 0.01) okKinds.add(x.e.kind)
    if (note.kind === 'foldTooMuch' && x.e.shanten <= best.e.shanten && x.total >= best.total - Math.max(300, Math.abs(best.total) * 0.1)) okKinds.add(x.e.kind)
  }
  okKinds.delete(k)
  const rows = scores
    .map((x) => {
      const d = riichi.map((t) => dangerAgainst(s, 0, x.e.kind, t.seat)).sort((a, b) => b.score - a.score)[0]
      return { kind: x.e.kind, shanten: x.e.shanten, danger: d?.label ?? '', reason: d?.reasons[0] ?? '' }
    })
    .sort((a, b) => a.kind - b.kind)
  return {
    id: `${Date.now()}-pf-${k}`,
    date: Date.now(),
    ruleId: 'replay.pushfold',
    catalogIds: [],
    title: note.kind === 'pushTooMuch' ? '押し引き：押しすぎた局面' : '押し引き：降りすぎた局面',
    hand: s.players[0].hand.map(kindOf),
    discard: k,
    best: [...okKinds],
    dora: v.doraIndicators,
    myDiscards: s.players[0].discards.map((d) => kindOf(d.tile)),
    visibleOutside: v.visibleOutside.slice(),
    meldCount: s.players[0].melds.length,
    mode: 'pushfold',
    pf: {
      strategy,
      text: note.text.replace(/^【押し引き】/, ''),
      threats: riichi.map((t) => {
        const p = s.players[t.seat]
        return { name: displayName(s, t.seat), discards: p.discards.map((d) => kindOf(d.tile)), riichiAt: p.riichiIndex, dealer: t.seat === s.dealer }
      }),
      rows,
    },
  }
}

/** 鳴ける牌が出たときの判断を記録する（respond の「前」に呼ぶ）。リーチ中・ロンの判断は記録しない */
export function analyzeCall(s: GameState, opts: CallOptions, a: CallAction, turn: number): CallEvent | null {
  const ph = s.phase
  if (ph.type !== 'response' || s.players[0].riichi) return null
  if (a.type === 'ron') return null
  if (!opts.pon.length && !opts.chi.length && !opts.minkan) return null
  const adv = callAdvice(s, 0, opts, 'auto')
  const rec = adv.recommended.type === 'ron' ? 'pass' : adv.recommended.type
  return { t: 'call', turn, tile: kindOf(ph.tile), from: displayName(s, ph.from), chosen: a.type, rec, lines: adv.lines.slice(0, 3), snap: takeSnap(s) }
}

/** オーラスの開始時に、順位の条件を記録する。オーラスでなければ null */
export function analyzeAllLast(s: GameState): AllLastEvent | null {
  const v = buildView(s)
  if (!v.allLast) return null
  const sc = scoresOf(v)
  const rank = v.rank
  const lines: string[] = [`オーラス開始時：あなたは${rank}位（${sc[0]}点）。`]
  const ev: AllLastEvent = { t: 'allLast', rank, score: sc[0], lines }
  if (rank === 1) {
    const second = [...sc].sort((a, b) => b - a)[1]
    lines.push(`2位との差は${sc[0] - second}点。和了るか、放銃を避けて流局まで粘れば1位を守れる場面です。`)
    return ev
  }
  const target = rank - 1
  const cands = handCands(v.rules.kiriageMangan)
  const need = (from: number | null) => {
    for (const c of cands) {
      const o = winOutcome(v, c.base, from)
      if (myRankIn(v, add(sc, o.delta)) <= target) return { c, o }
    }
    return null
  }
  // 1つ上の順位の相手（ロンはその相手からとほかの相手から、ツモ）
  const ranks = rankIn(sc, v.startDealer)
  const above = [1, 2, 3].find((i) => ranks[i] === target) ?? null
  const tsumo = need(null)
  const others = [1, 2, 3].filter((i) => i !== above)
  const ronOther = others.map((i) => need(i)).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.c.base - b.c.base)[0]
  const ronAbove = above !== null ? need(above) : null
  lines.push(`${target}位に上がる条件（目安）：`)
  if (ronAbove && above !== null) lines.push(`・${displayName(s, above)}からロン：${ronAbove.c.label}（${ronAbove.o.text}）以上`)
  if (ronOther) lines.push(`・ほかの相手からロン：${ronOther.c.label}（${ronOther.o.text}）以上`)
  if (tsumo) lines.push(`・ツモ：${tsumo.c.label}（${tsumo.o.text}）以上`)
  if (!ronAbove && !ronOther && !tsumo) lines.push('・この局の和了だけでは届きません。')
  return ev
}

// ---------------------------------------------------------------- 評価

export type Category = 'efficiency' | 'attack' | 'defense' | 'pushfold' | 'call' | 'riichi' | 'value' | 'placement'
export const CATEGORIES: Category[] = ['efficiency', 'attack', 'defense', 'pushfold', 'call', 'riichi', 'value', 'placement']
export const CATEGORY_JP: Record<Category, string> = {
  efficiency: '牌効率',
  attack: '攻撃',
  defense: '守備',
  pushfold: '押し引き',
  call: '鳴き',
  riichi: 'リーチ',
  value: '打点',
  placement: '着順',
}

/** 評価に使う最小限の型（report.ts の型に依存しないように） */
export interface ReplayDecision {
  verdict: 'best' | 'good' | 'soso' | 'bad'
  chosen: number
  best: number
  m?: DecisionMeta
}
export interface ReplayRound {
  label: string
  decisions: ReplayDecision[]
  delta: number
  events?: RoundEvent[]
  /** 自分が和了した点数（和了していなければ無し） */
  win?: number
  dealIn?: number
  /** 局の終了時の自分の順位 */
  rankAfter?: number
  rn?: number
}
export interface ReplayGame {
  rounds: ReplayRound[]
  rank: number | null
}

export interface CategoryScore {
  cat: Category
  /** 0〜100。判断の数が少なすぎるときは null */
  score: number | null
  /** 対象になった判断の数 */
  n: number
  /** 根拠（1行ずつ） */
  basis: string[]
  /** 結果（順位など）を含む評価か */
  resultBased?: boolean
}

const W = { best: 1, good: 0.85, soso: 0.5, bad: 0 }
const MIN_N = 3
const pct = (x: number) => Math.round(x * 100)

export function categoryScores(g: ReplayGame): CategoryScore[] {
  const ds = g.rounds.flatMap((r) => r.decisions)
  const calls = g.rounds.flatMap((r) => (r.events ?? []).filter((e): e is CallEvent => e.t === 'call'))
  const out: CategoryScore[] = []
  const mk = (cat: Category, vals: number[], basis: string[], resultBased = false): CategoryScore => ({
    cat,
    score: vals.length >= MIN_N ? pct(vals.reduce((a, b) => a + b, 0) / vals.length) : null,
    n: vals.length,
    basis: vals.length >= MIN_N ? basis : [vals.length ? `対象の判断が${vals.length}回だけなので、評価はまだ出しません。` : 'この対局では、対象になる場面がありませんでした。', ...basis.slice(1)],
    resultBased,
  })

  // 牌効率：リーチを受けていない打牌を、牌効率の評価で採点
  const eff = ds.filter((d) => !d.m?.threat)
  const effBad = eff.filter((d) => d.verdict === 'bad').length
  const effBest = eff.filter((d) => d.verdict === 'best').length
  out.push(mk('efficiency', eff.map((d) => W[d.verdict]), [`リーチを受けていない打牌${eff.length}回のうち、最善${effBest}回・要注意${effBad}回。`]))

  // 攻撃：手が近い（1シャンテン以内）・AI が攻めると判断した場面で、手を後退させなかったか
  const att = ds.filter((d) => d.m && ((d.m.threat && d.m.strategy && ATTACK.includes(d.m.strategy)) || (!d.m.threat && d.m.bestSh <= 1)))
  const attBack = att.filter((d) => d.m!.sh > d.m!.bestSh).length
  const ri = ds.filter((d) => d.m?.riichi)
  const riMiss = ri.filter((d) => d.m!.riichi!.rec && !d.m!.riichi!.chosen).length
  out.push(mk('attack', att.map((d) => (d.m!.sh > d.m!.bestSh ? 0 : 1)), [`手が近い・攻めるべき場面${att.length}回のうち、手を後退させた打牌${attBack}回。`, ...(riMiss ? [`リーチを推奨した場面でダマにしたのが${riMiss}回。`] : [])]))

  // 守備：リーチを受けた打牌で、最も安全な牌との危険度の差
  const def = ds.filter((d) => d.m?.threat && d.m.dealIn !== undefined && d.m.minDeal !== undefined)
  const defVals = def.map((d) => {
    // 攻める判断が正しい場面（AI も攻撃）の危険牌は減点しない
    if (d.m!.strategy && ATTACK.includes(d.m!.strategy)) return 1
    return Math.max(0, Math.min(1, 1 - (d.m!.dealIn! - d.m!.minDeal!) / 0.08))
  })
  const defRisky = def.filter((d) => !(d.m!.strategy && ATTACK.includes(d.m!.strategy)) && d.m!.dealIn! - d.m!.minDeal! > 0.03).length
  const dealIns = g.rounds.filter((r) => r.dealIn).length
  out.push(mk('defense', defVals, [`リーチを受けた打牌${def.length}回のうち、より安全な牌があったのに危険な牌を切ったのが${defRisky}回。`, `（参考）この対局の放銃${dealIns}回。放銃したかどうかは評価に入れていません。`]))

  // 押し引き
  const pf = ds.filter((d) => d.m?.pf)
  const push = pf.filter((d) => d.m!.pf === 'pushTooMuch').length
  const fold = pf.filter((d) => d.m!.pf === 'foldTooMuch').length
  out.push(mk('pushfold', pf.map((d) => (d.m!.pf === 'ok' ? 1 : 0)), [`リーチを受けた打牌${pf.length}回のうち、押しすぎ${push}回・降りすぎ${fold}回。`]))

  // 鳴き
  const callMiss = calls.filter((c) => c.rec !== 'pass' && c.chosen === 'pass').length
  const callOver = calls.filter((c) => c.rec === 'pass' && c.chosen !== 'pass').length
  out.push(mk('call', calls.map((c) => (sameCall(c) ? 1 : 0)), [`鳴ける牌が出た場面${calls.length}回のうち、有力な鳴きを見送ったのが${callMiss}回、鳴かない方がよかったのが${callOver}回。`]))

  // リーチ
  const riOver = ri.filter((d) => !d.m!.riichi!.rec && d.m!.riichi!.chosen).length
  out.push(mk('riichi', ri.map((d) => (d.m!.riichi!.rec === d.m!.riichi!.chosen ? 1 : 0)), [`リーチできた場面${ri.length}回のうち、AIと判断が違ったのはダマ${riMiss}回・リーチ${riOver}回。`]))

  // 打点：同じシャンテン数の候補の中で、打点の見込みを残せたか
  const val = ds.filter((d) => d.m?.valueRatio !== undefined)
  const valLow = val.filter((d) => (d.m!.valueRatio ?? 1) < 0.75)
  const wins = g.rounds.filter((r) => r.win).map((r) => r.win!)
  out.push(
    mk('value', val.map((d) => d.m!.valueRatio!), [
      `テンパイ・1シャンテンで打点を比べられた打牌${val.length}回のうち、打点の見込みを大きく下げた（同じ速さの最高打点の75%未満）打牌${valLow.length}回。`,
      wins.length ? `（参考）和了${wins.length}回・平均${Math.round(wins.reduce((a, b) => a + b, 0) / wins.length)}点。` : '（参考）この対局の和了はありませんでした。',
    ]),
  )

  // 着順：最終順位（結果）＋オーラスの条件
  const al = g.rounds.filter((r) => r.events?.some((e) => e.t === 'allLast'))
  const plBasis: string[] = []
  if (g.rank) plBasis.push(`最終順位は${g.rank}位。`)
  for (const r of al) {
    const e = r.events!.find((x): x is AllLastEvent => x.t === 'allLast')!
    plBasis.push(allLastOutcome(e, r))
  }
  out.push({ cat: 'placement', score: g.rank ? [100, 75, 45, 15][g.rank - 1] : null, n: g.rank ? 1 : 0, basis: plBasis.length ? plBasis : ['対局が終局まで進まなかったので、評価はまだ出しません。'], resultBased: true })
  return out
}

const sameCall = (c: CallEvent) => c.chosen === c.rec || (c.chosen !== 'pass' && c.rec !== 'pass' && c.chosen !== 'minkan' && c.rec !== 'minkan')

function allLastOutcome(e: AllLastEvent, r: ReplayRound): string {
  if (e.rank === 1) return r.dealIn ? 'オーラスはトップ目で始まりましたが、放銃しました。' : r.win ? 'オーラスはトップ目から和了って、1位を守りました。' : 'オーラスはトップ目で始まりました。'
  const up = r.rankAfter !== undefined && r.rankAfter < e.rank
  if (r.win) return up ? `オーラスの和了（+${r.delta}点）で、${r.rankAfter}位に上がりました。` : `オーラスで和了（+${r.delta}点）しましたが、順位は上がりませんでした。条件を満たす打点を意識した手づくりも検討しましょう。`
  if (r.dealIn) return `オーラスは${e.rank}位で始まり、放銃しました。`
  return `オーラスは${e.rank}位で始まりました（和了なし）。`
}

// ---------------------------------------------------------------- 重要局面

export type SceneKind = 'pushfold' | 'call' | 'riichi' | 'value' | 'allLast' | 'defense'
export const SCENE_JP: Record<SceneKind, string> = {
  pushfold: '押し引き',
  call: '鳴きの判断',
  riichi: 'リーチ・ダマ',
  value: '打点',
  allLast: 'オーラス条件',
  defense: '守備',
}

export interface Scene {
  kind: SceneKind
  roundLabel: string
  /** 局の中で何打目か（鳴きは何打目のあとか） */
  turn: number
  title: string
  lines: string[]
  /** 牌の表示（あなた → AI推奨） */
  chosen?: number
  best?: number
  /** 並べ替え用の重要度（大きいほど上） */
  weight: number
  /** そのときの場の状況 */
  snap?: Snap
  /** 牌譜の局（通算の局数） */
  rn?: number
}

const SCENE_LIMIT = 10

export function extractScenes(g: ReplayGame): Scene[] {
  const out: Scene[] = []
  for (const r of g.rounds) {
    const from = out.length
    r.decisions.forEach((d, i) => {
      const m = d.m
      if (!m) return
      const turn = i + 1
      if (m.pf === 'pushTooMuch' || m.pf === 'foldTooMuch') {
        out.push({
          kind: 'pushfold',
          roundLabel: r.label,
          turn,
          title: m.pf === 'pushTooMuch' ? '押しすぎた局面' : '降りすぎた局面',
          lines: [`AIの方針は「${m.strategy}」。${m.pf === 'pushTooMuch' ? '手の価値に比べて、危険な牌を押しています。' : '押す価値がある手を崩して降りています。'}`],
          chosen: d.chosen,
          best: d.best,
          weight: 9,
          snap: m.snap,
        })
      } else if (m.threat && m.dealIn !== undefined && m.minDeal !== undefined && m.dealIn - m.minDeal > 0.05 && !(m.strategy && ATTACK.includes(m.strategy))) {
        out.push({ kind: 'defense', roundLabel: r.label, turn, title: 'より安全な牌があった', lines: ['リーチを受けている局面で、危険度の高い牌を選んでいます。'], chosen: d.chosen, best: d.best, weight: 6, snap: m.snap })
      }
      if (m.riichi && m.riichi.rec !== m.riichi.chosen) {
        out.push({
          kind: 'riichi',
          roundLabel: r.label,
          turn,
          title: m.riichi.rec ? 'リーチした方がよかったかも（ダマを選択）' : 'ダマの方がよかったかも（リーチを選択）',
          lines: [`AIの判断：${m.riichi.rec ? 'リーチ' : 'ダマ'}。${m.riichi.why}`],
          chosen: d.chosen,
          weight: 7,
          snap: m.snap,
        })
      }
      if (m.valueRatio !== undefined && m.valueRatio < 0.6 && (m.valueLoss ?? 0) >= 1000) {
        out.push({ kind: 'value', roundLabel: r.label, turn, title: '打点を下げた打牌', lines: [`同じ速さの候補と比べて、打点の見込みが約${m.valueLoss}点下がっています（ドラ・役の牌を手放したなど）。`], chosen: d.chosen, best: d.best, weight: 5, snap: m.snap })
      }
    })
    for (const e of r.events ?? []) {
      if (e.t === 'call' && !sameCall(e)) {
        const missed = e.rec !== 'pass' && e.chosen === 'pass'
        out.push({
          kind: 'call',
          roundLabel: r.label,
          turn: e.turn,
          title: missed ? `有力な鳴きを見逃した（${kindLabel(e.tile)}）` : `鳴かない方がよかったかも（${kindLabel(e.tile)}）`,
          lines: [`${e.from}の${kindLabel(e.tile)}に対して、あなたは「${CALL_JP[e.chosen]}」、AIは「${CALL_JP[e.rec]}」。`, ...e.lines.slice(0, 2)],
          chosen: e.tile,
          weight: missed ? 8 : 6,
          snap: e.snap,
        })
      }
      if (e.t === 'allLast') {
        out.push({ kind: 'allLast', roundLabel: r.label, turn: 0, title: `オーラスの条件（開始時${e.rank}位）`, lines: [...e.lines.slice(1), allLastOutcome(e, r)], weight: 7.5 })
      }
    }
    if (r.rn !== undefined) for (let i = from; i < out.length; i++) out[i].rn = r.rn
  }
  return out
    .map((x, order) => ({ x, order }))
    .sort((a, b) => b.x.weight - a.x.weight || a.order - b.order)
    .slice(0, SCENE_LIMIT)
    .map((v) => v.x)
}

export const CALL_JP: Record<CallAction['type'], string> = { pass: '鳴かない', ron: 'ロン', pon: 'ポン', chi: 'チー', minkan: 'カン' }

/** 何切るの再出題で、押し引きの局面を採点する */
export function gradePushFold(rec: MistakeRecord, chosen: Kind): boolean {
  return rec.best.includes(chosen)
}

export type { DiscardEval }
