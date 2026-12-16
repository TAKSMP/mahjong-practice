// テレパシー：CPU が「なぜその行動を取ったか」を、心の中のセリフとして組み立てる。
// 行動そのものは cpuTurnAction と同じものを使うので、表示した考えと実際の打牌が必ず一致する。

import { DEPTH, cpuTurnAction, type CpuLevel } from './ai'
import { evaluateDiscards, recommend, type DiscardEval } from './analysis'
import { doraIndicators, getTurnOptions, isOpen, visibleCounts, type GameState, type TurnAction } from './game'
import { threats } from './safety'
import { decidePushFold, riichiOrDama } from './pushFold'
import { analyzeShapes } from './shapes'
import { shanten } from './shanten'
import { doraFromIndicator, isDragon, isHonor, isTerminal, isYaochu, kindOf, kindReading, numOf, suitOf, toCounts, type Kind } from './tiles'

export interface Thought {
  seat: number
  action: TurnAction
  /** 心の声（1文ずつ） */
  lines: string[]
}

const SUIT_NAME = ['萬子', '筒子', '索子']
const SH_TEXT = ['テンパイ', 'イーシャンテン', 'リャンシャンテン', 'サンシャンテン']
const shText = (n: number) => (n < 0 ? '和了' : SH_TEXT[n] ?? `${n}シャンテン`)
const nm = (k: Kind) => kindReading(k)

/** 「誰が」を、CPU 本人から見た言い方ではなく画面の呼び方で（あなた・下家・対面・上家） */
const who = (s: GameState, seat: number) => s.players[seat].name

function isYakuhai(s: GameState, seat: number, k: Kind) {
  return isDragon(k) || k === 27 + s.roundWind || k === 27 + ((seat - s.dealer + 4) % 4)
}

/** 手牌の中で、その牌とつながる牌（同じ色の±2以内・同じ牌）があるか */
function connected(counts: number[], k: Kind): boolean {
  if (counts[k] >= 1) return true
  if (isHonor(k)) return false
  const n = numOf(k)
  for (const d of [-2, -1, 1, 2]) {
    const m = n + d
    if (m >= 1 && m <= 9 && counts[k + d] > 0) return true
  }
  return false
}

/** 序盤（最初の6枚）に、自分以外が切った牌 */
function earlyDiscards(s: GameState, seat: number): { kind: Kind; by: number }[] {
  const out: { kind: Kind; by: number }[] = []
  s.players.forEach((p, i) => {
    if (i === seat) return
    p.discards.slice(0, 6).forEach((d) => out.push({ kind: kindOf(d.tile), by: i }))
  })
  return out
}

/** 手の方針（狙えそうな役）を、見えている形から読む */
function planLines(s: GameState, seat: number, level: CpuLevel): string[] {
  const p = s.players[seat]
  const counts = toCounts(p.hand)
  const kinds = p.hand.map(kindOf)
  const lines: string[] = []
  const pairs = counts.filter((c) => c >= 2).length
  const open = isOpen(p)
  // 役牌
  const yh = counts.map((c, k) => (c >= 2 && isYakuhai(s, seat, k) ? k : -1)).filter((k) => k >= 0)
  if (yh.length) {
    const k = yh[0]
    lines.push(counts[k] >= 3 ? `${nm(k)}は暗刻だから、役はもう確定してる。` : `${nm(k)}が対子だから、出たらポンして役を作れる。`)
  }
  // 七対子
  if (!open && pairs >= 4 && yh.length === 0) lines.push(`対子が${pairs}組あるから、七対子（チートイツ）も狙えそうだ。`)
  // 染め手
  const bySuit = [0, 0, 0]
  let honors = 0
  for (const k of kinds) isHonor(k) ? honors++ : bySuit[suitOf(k)]++
  for (const m of p.melds) for (const t of m.tiles) isHonor(kindOf(t)) ? honors++ : bySuit[suitOf(kindOf(t))]++
  const main = bySuit.indexOf(Math.max(...bySuit))
  const others = bySuit.reduce((a, b, i) => (i === main ? a : a + b), 0)
  if (bySuit[main] + honors >= 10 && others <= 3 && level !== 'weak') {
    lines.push(`${SUIT_NAME[main]}${honors ? 'と字牌' : ''}が多いから、${others === 0 && honors === 0 ? '清一色' : '混一色'}（染め手）を目指したい。`)
  }
  // タンヤオ
  const yaochu = kinds.filter(isYaochu).length + p.melds.flatMap((m) => m.tiles).filter((t) => isYaochu(kindOf(t))).length
  if (yaochu <= 2 && yh.length === 0 && (s.rules.kuitan || !open)) lines.push(`么九牌（1・9・字牌）が少ないから、タンヤオで行けそうだ。`)
  // ドラ
  const doras = doraIndicators(s).map((t) => doraFromIndicator(kindOf(t)))
  const myDora = [...new Set(kinds.filter((k) => doras.includes(k)))]
  const red = p.hand.filter((t) => s.redTiles.includes(t)).length
  if (myDora.length) lines.push(`ドラの${myDora.map(nm).join('・')}は、点数が上がるから大事にしたい。`)
  else if (red) lines.push(`赤ドラがあるから、なるべく使い切りたい。`)
  return level === 'weak' ? lines.slice(0, 1) : level === 'normal' ? lines.slice(0, 2) : lines.slice(0, 3)
}

/** 有効牌の読み（河から、山に残っていそうな牌を考える） */
function readLines(s: GameState, seat: number, e: DiscardEval, level: CpuLevel): string[] {
  const lines: string[] = []
  if (e.ukeire.length === 0) return lines
  const total = e.ukeireTotal
  const kinds = e.ukeire.length
  if (e.shanten > 0) lines.push(`これで有効牌は${kinds}種類・${total}枚。`)
  if (level === 'weak') return lines
  // 先読み：テンパイしたときの待ちの良さ（ふつう以上）
  const q = e.quality
  if (q && e.shanten === 1 && q.goodTenpaiRate !== null) {
    const shapeWord = q.goodTenpaiRate >= 0.85 ? '有効牌のどれを引いても、両面以上の良い待ちでテンパイできる' : q.goodTenpaiRate >= 0.4 ? '良い待ちになる引きと、愚形になる引きが混ざっている' : 'テンパイしても、嵌張やシャンポンの愚形になりやすい'
    lines.push(`形は${q.iishantenType ?? 'イーシャンテン'}。${shapeWord}。`)
  } else if (q && e.shanten === 2 && q.nextUkeire !== null && level === 'strong') {
    lines.push(`2手先まで考えると、有効牌を引いた後もイーシャンテンの受けが広く残る形を選びたい。`)
  }
  // 残す複合形（ふつう以上）
  const after = s.players[seat].hand.filter((t) => t !== e.tile)
  const shape = analyzeShapes(after).find((x) => !x.kinds.includes(e.kind))
  if (shape && e.shanten >= 1) lines.push(`${shape.label}は${shape.type}。${shape.note}から大事にしたい。`)
  // 序盤に近くの牌が切られている → その周りは山に残っていそう
  const early = earlyDiscards(s, seat)
  const rich = e.ukeire.filter((u) => u.remaining >= 2).sort((a, b) => b.remaining - a.remaining)
  for (const u of rich) {
    if (isHonor(u.kind)) continue
    const hit = early.find((d) => !isHonor(d.kind) && suitOf(d.kind) === suitOf(u.kind) && Math.abs(numOf(d.kind) - numOf(u.kind)) <= 2 && d.kind !== u.kind)
    if (hit) {
      lines.push(`序盤に${who(s, hit.by)}が${nm(hit.kind)}を切ってるから、${nm(u.kind)}の周りは持たれていなさそう。${nm(u.kind)}はまだ${u.remaining}枚見えていないし、山に残っていそうだから、${nm(u.kind)}を引ける形は残しておこう。`)
      break
    }
  }
  // もう見えている有効牌
  const vis = visibleCounts(s, seat)
  const dead = e.ukeire.find((u) => u.remaining <= 1 && vis[u.kind] >= 2)
  if (dead && level === 'strong') lines.push(`${nm(dead.kind)}はもう${vis[dead.kind]}枚見えてるから、そこはあまり期待できない。`)
  return lines
}

/** その牌を切る理由 */
function discardReason(s: GameState, seat: number, e: DiscardEval): string {
  const p = s.players[seat]
  const after = p.hand.filter((t) => t !== e.tile)
  const counts = toCounts(after)
  const k = e.kind
  const vis = visibleCounts(s, seat)[k]
  const shown = vis >= 2 ? `河に既に${vis}枚出てる` : vis === 1 ? `河に1枚出てる` : ''
  if (isHonor(k) && !connected(counts, k)) {
    if (isYakuhai(s, seat, k)) return vis >= 2 ? `${shown}${nm(k)}は役牌だけど、もう重なる見込みがない` : vis === 1 ? `${shown}${nm(k)}は役牌だけど、残り2枚で重なる見込みは薄い` : `1枚だけの${nm(k)}は役牌だけど、重なる前に、相手に鳴かれないうちに手放したい`
    return `${shown ? shown : 'ひとつだけの'}${nm(k)}は、役にもならないし使いにくい`
  }
  if (isTerminal(k) && !connected(counts, k)) return `${shown ? shown : '端っこの'}${nm(k)}は、つながる牌がなくて使いにくい`
  if (counts[k] >= 1) return `${nm(k)}は重なってるけど、ここは1枚外しても形が崩れない`
  return `${nm(k)}は、ほかの牌とのつながりが一番弱い`
}

/** 有効牌の数が同じ候補から、どうしてこの牌を選んだか */
function tieBreak(s: GameState, seat: number, e: DiscardEval, alt: DiscardEval): string {
  const a = nm(alt.kind), c = nm(e.kind)
  const head = `${a}を切っても有効牌の数は同じ。`
  if (alt.isDora || alt.isRed) return `${head}でも${a}はドラだから、打点のために残す。`
  if (!isYaochu(alt.kind) && isYaochu(e.kind)) return `${head}でも真ん中寄りの${a}は、あとで両面（リャンメン）になりやすいから残す。`
  if (e.danger.score + 10 < alt.danger.score) return `${head}${c}のほうが、あとで危なくなりにくい（安全度が高い）から先に切る。`
  if (isHonor(e.kind) && isHonor(alt.kind)) {
    const vis = visibleCounts(s, seat)
    if (vis[e.kind] > vis[alt.kind]) return `${head}${c}は${vis[e.kind]}枚見えていて重なりにくいから、こっちを先に切る。`
  }
  return `${head}迷うところだけど、${c}のほうが手に残す意味が少ない。`
}

/** CPU の手番の考え（打牌・リーチ・暗槓・ツモ和了） */
export function cpuThink(s: GameState, seat: number, level: CpuLevel): Thought {
  const action = cpuTurnAction(s, seat, level)
  const p = s.players[seat]
  const lines: string[] = []
  const opts = getTurnOptions(s, seat)

  if (action.type === 'tsumo') return { seat, action, lines: ['きた！ 和了の形だ。ツモ！'] }
  if (action.type === 'kyuushu') return { seat, action, lines: ['么九牌が9種類以上ある……この配牌は和了りが遠すぎる。', '九種九牌で流してしまおう。'] }
  if (p.riichi && action.type === 'discard') {
    return { seat, action, lines: [`リーチ中だから、和了り牌じゃなければツモ切りするしかない。`, `${nm(kindOf(action.tile))}は違う……次こそ来い。`] }
  }
  if (action.type === 'ankan' || action.type === 'kakan') {
    return { seat, action, lines: [`${nm(action.kind)}が4枚そろった。手の形を崩さずにカンできるし、ドラも増えるからカンしよう。`] }
  }
  if (action.type !== 'discard') return { seat, action, lines: ['……'] }

  const evals = evaluateDiscards(s, seat, level !== 'weak', 'auto', DEPTH[level])
  const e = evals.find((x) => x.tile === action.tile) ?? evals[0]
  const curSh = shanten(toCounts(p.hand), p.melds.length)
  const ths = threats(s, seat)
  const riichiBy = ths.filter((t) => t.reason === 'riichi').map((t) => t.seat)

  // 1. 今の状況
  if (curSh <= 0 && e.shanten === 0) lines.push(`よし、テンパイできる！`)
  else lines.push(`今は${shText(Math.max(0, e.shanten))}。${e.shanten >= 3 ? 'まだ先は長いな。' : e.shanten === 1 ? 'もう少しでテンパイだ。' : ''}`)

  // 2. 方針（狙う役）
  if (e.shanten > 0 || level !== 'weak') lines.push(...planLines(s, seat, level))

  // 3. 相手のリーチ
  const rec = level !== 'weak' ? recommend(s, seat, evals) : null
  // つよい：実際の判断と同じ押し引きの計算（和了見込み×打点 と 放銃見込み×失点）を言葉にする
  const rths = ths.filter((t) => t.reason === 'riichi')
  const pf = level === 'strong' && rths.length ? decidePushFold(s, seat, evals, rths) : null
  if (pf) {
    const names = rths.map((t) => who(s, t.seat)).join('・')
    lines.push(`${names}のリーチを考えると、方針は「${pf.strategy}」。${pf.why[0]}`)
    const sc = pf.best
    if (sc.dealIn > 0.005 && e.danger.reasons.length) lines.push(`${nm(e.kind)}は${e.danger.label}。${e.danger.reasons[e.danger.reasons.length - 1]}`)
    const hot = pf.reads.filter((r) => r.yakuHints.length).map((r) => `${who(s, r.seat)}は${r.yakuHints[0]}`)
    if (hot.length) lines.push(`${hot.join('、')}。打点にも気をつけたい。`)
    if (pf.why[1]) lines.push(pf.why[1])
  } else if (riichiBy.length) {
    const names = riichiBy.map((x) => who(s, x)).join('と')
    if (rec && rec.mode === 'defend') {
      lines.push(`${names}がリーチしてる……${e.shanten >= 2 ? 'こっちはまだ遠いから' : '手を進める牌が危ないから'}、今回は降りよう。`)
      if (e.danger.reasons.length) lines.push(`${nm(e.kind)}なら${e.danger.label === '現物' ? '現物で絶対に当たらない' : e.danger.label}。${e.danger.reasons[0]}`)
    } else if (rec && rec.mode === 'balance') {
      lines.push(`${names}がリーチしてるけど、こっちもイーシャンテン。危なすぎない牌で手を進めよう（回し打ち）。`)
      if (e.danger.reasons.length) lines.push(e.danger.reasons[0])
    } else if (level === 'weak') {
      lines.push(`${names}のリーチ……でも気にせずいこう。`)
    } else {
      lines.push(`${names}のリーチは怖いけど、こっちも${e.shanten === 0 ? 'テンパイ' : 'いい形'}だから押す。`)
    }
  }

  // 4. 何を残すか（河読み）
  const folding = pf ? pf.strategy === 'ベタオリ' || pf.strategy === '守備優先' : !!rec && rec.mode === 'defend'
  if (!folding) lines.push(...readLines(s, seat, e, level))

  // 5. 比較（強いCPUほど他の候補と比べる）
  if (level === 'strong' && !folding) {
    const alt = evals
      .filter((x) => !x.forbidden && x.kind !== e.kind)
      .sort((a, b) => a.shanten - b.shanten || b.ukeireTotal - a.ukeireTotal)[0]
    if (alt) {
      if (alt.shanten > e.shanten) lines.push(`${nm(alt.kind)}を切ると${shText(alt.shanten)}に戻っちゃうから、それはなし。`)
      else if (alt.ukeireTotal < e.ukeireTotal) lines.push(`${nm(alt.kind)}を切るのも考えたけど、有効牌が${alt.ukeireTotal}枚に減る。${nm(e.kind)}なら${e.ukeireTotal}枚だ。`)
      else if (alt.ukeireTotal === e.ukeireTotal && alt.ukeireTotal > 0) lines.push(tieBreak(s, seat, e, alt))
    }
    if (ths.length && !riichiBy.length) {
      const open = ths.find((t) => t.reason === 'open')
      if (open) lines.push(`${who(s, open.seat)}の鳴きが多いから、${nm(e.kind)}が当たらないかも少し気にしておく。`)
    }
  } else if (level === 'normal' && (!rec || rec.mode !== 'defend')) {
    const alt = evals.filter((x) => !x.forbidden && x.kind !== e.kind).sort((a, b) => a.shanten - b.shanten || b.ukeireTotal - a.ukeireTotal)[0]
    if (alt && alt.shanten === e.shanten && alt.ukeireTotal < e.ukeireTotal) lines.push(`${nm(alt.kind)}より${nm(e.kind)}を切るほうが、有効牌が多い。`)
  }

  // 6. テンパイ：待ちとリーチ判断
  if (e.shanten === 0 && e.waits.length) {
    const waits = e.waits.map((w) => `${nm(w.kind)}（残り${w.remaining}枚）`).join('・')
    lines.push(`待ちは${waits}。`)
    if (action.riichi) {
      const best = Math.max(...e.waits.map((w) => w.riichiPoints))
      lines.push(level === 'strong' && best ? `リーチすれば${best}点くらいは見込める。リーチ！` : `リーチして、和了りを狙おう！`)
    } else if (!isOpen(p) && opts.riichiTiles.length && level === 'strong') {
      lines.push(riichiOrDama(s, seat, e, ths).why)
    }
  }

  // 7. 結論
  const why = discardReason(s, seat, e)
  if (level === 'weak' && rec === null) {
    const best = evals.filter((x) => !x.forbidden).sort((a, b) => b.value - a.value)[0]
    if (best && best.kind !== e.kind) lines.push(`うーん、${nm(best.kind)}も迷うけど……なんとなくこっち。`)
  }
  const doraNote = e.isDora || e.isRed ? `${e.isDora ? 'ドラ' : '赤ドラ'}の${nm(e.kind)}は惜しいけど、${e.shanten === 0 ? 'テンパイを取るためには' : '手を進めるためには'}仕方ない。` : ''
  lines.push(
    folding
      ? `${doraNote}${nm(e.kind)}を切ろう。`
      : doraNote
        ? `${doraNote}${nm(e.kind)}を切ろう${action.riichi ? '（リーチ宣言）' : ''}。`
        : `${why}から、${nm(e.kind)}を切ろう${action.riichi ? '（リーチ宣言）' : ''}。`,
  )
  return { seat, action, lines: lines.filter((l) => l.trim().length > 0) }
}
