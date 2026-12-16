// 危険度（放銃リスク）の推定
// リーチ者（と、3副露以上の相手）に対して、各牌がどれくらい危ないかを
// 「現物・スジ・壁・字牌の見え方」から推定する。

import { doraIndicators, isOpen, type GameState } from './game'
import { readOpponent } from './opponent'
import { NUM_READING, SUIT_READING, doraFromIndicator, isHonor, isDragon, kindLabel, kindOf, numOf, type Kind } from './tiles'

export interface Threat {
  seat: number
  /** リーチ = 1.0、3副露以上 = 0.6（守りの方針では、鳴き・門前の相手も軽く見積もる） */
  weight: number
  reason: 'riichi' | 'open' | 'dama'
}

export function threats(s: GameState, viewer: number): Threat[] {
  const res: Threat[] = []
  s.players.forEach((p, seat) => {
    if (seat === viewer) return
    if (p.riichi) {
      res.push({ seat, weight: 1, reason: 'riichi' })
      return
    }
    // リーチしていない相手も、公開情報からテンパイしていそうなら脅威に数える（鳴き・ダマ）
    const r = readOpponent(s, seat)
    if (r.tenpai >= 0.5) {
      const weight = Math.min(0.9, (0.35 + 0.45 * r.tenpai) * (1 + 0.25 * r.value))
      res.push({ seat, weight: Math.round(weight * 100) / 100, reason: isOpen(p) ? 'open' : 'dama' })
    }
  })
  return res
}

/**
 * 守りの方針用：リーチしていない相手も「手が進んでいるかもしれない」相手として見積もる。
 * - 誰かがリーチしているとき：リーチ者（1.0）を中心に守る。ほかは、3副露以上の相手だけ 0.5 で見る
 * - 誰もリーチしていないとき：3副露以上 0.7、1〜2副露 0.5、門前でリーチなし（ダマの可能性）0.4
 */
export function allThreats(s: GameState, viewer: number): Threat[] {
  const anyRiichi = s.players.some((p, seat) => seat !== viewer && p.riichi)
  const res: Threat[] = []
  s.players.forEach((p, seat) => {
    if (seat === viewer) return
    if (p.riichi) res.push({ seat, weight: 1, reason: 'riichi' })
    else if (isOpen(p) && p.melds.length >= 3) res.push({ seat, weight: anyRiichi ? 0.5 : 0.7, reason: 'open' })
    else if (anyRiichi) return
    else if (isOpen(p)) res.push({ seat, weight: 0.5, reason: 'open' })
    else res.push({ seat, weight: 0.4, reason: 'dama' })
  })
  return res
}

/** target に対して安全が確定している牌の種類（現物） */
export function genbutsu(s: GameState, target: number): Set<Kind> {
  const p = s.players[target]
  const set = new Set<Kind>()
  for (const d of p.discards) set.add(kindOf(d.tile))
  if (p.riichi && p.riichiIndex >= 0) {
    const rseq = p.discards[p.riichiIndex].seq
    for (const q of s.players) for (const d of q.discards) if (d.seq > rseq) set.add(kindOf(d.tile))
  }
  return set
}

export interface Danger {
  /** 0〜100（0 = 現物） */
  score: number
  label: '現物' | 'ほぼ安全' | '比較的安全' | 'やや危険' | '危険'
  /** 初心者向けの理由（1行ずつ、具体的な牌の名前で説明する） */
  reasons: string[]
  /** 理由に出てくる用語（解説を開くためのタグ） */
  terms: ('現物' | 'スジ' | 'カベ')[]
  /** 待ちの種類ごとに、当たる可能性が残っているか（現物のときは空） */
  waits?: WaitPossibility[]
}

export type WaitType = '両面' | '嵌張' | '辺張' | 'シャンポン' | '単騎'
export interface WaitPossibility {
  type: WaitType
  possible: boolean
  /** 否定・減点の理由（スジ・カベ・ワンチャンス・見えている枚数） */
  why?: string
}

/** 待ちの種類ごとの重み（当たりやすさの目安。確率ではない） */
const WAIT_WEIGHT: Record<WaitType, number> = { 両面: 26, 嵌張: 10, 辺張: 10, シャンポン: 8, 単騎: 4 }

function waitSummary(ws: WaitPossibility[]): string {
  const yes = [...new Set(ws.filter((w) => w.possible).map((w) => w.type))]
  const no = [...new Set(ws.filter((w) => !w.possible).map((w) => w.type))].filter((t) => !yes.includes(t))
  if (yes.length === 0) return '待ちの形から考えると、当たる形はほぼありません'
  return `当たる可能性が残る待ち：${yes.join('・')}${no.length ? `（${no.join('・')}は否定できる）` : ''}`
}

export function dangerLabel(score: number): Danger['label'] {
  if (score <= 0) return '現物'
  if (score <= 15) return 'ほぼ安全'
  if (score <= 35) return '比較的安全'
  if (score <= 60) return 'やや危険'
  return '危険'
}

/** viewer から見えている枚数（自分の手牌も含む） */
function seenCounts(s: GameState, viewer: number): number[] {
  const c = new Array(34).fill(0)
  for (const p of s.players) {
    for (const d of p.discards) if (d.calledBy === null) c[kindOf(d.tile)]++
    for (const m of p.melds) for (const t of m.tiles) c[kindOf(t)]++
  }
  for (const t of s.players[viewer].hand) c[kindOf(t)]++
  for (const t of doraIndicators(s)) c[kindOf(t)]++
  return c
}

function dangerVs(s: GameState, k: Kind, target: number, seen: number[]): Danger {
  const name = s.players[target].name
  const safe = genbutsu(s, target)
  if (safe.has(k)) {
    return {
      score: 0,
      label: '現物',
      reasons: [`現物（ゲンブツ）：${name}がすでに捨てた牌（リーチ後に他の人が捨てて通った牌も同じ）なので、${name}にはロンされません`],
      terms: ['現物'],
    }
  }
  const reasons: string[] = []
  const terms: Danger['terms'] = []
  const reasonsWaits: { v?: WaitPossibility[] } = {}
  const doras = doraIndicators(s).map((t) => doraFromIndicator(kindOf(t)))
  let score: number
  if (isHonor(k)) {
    const v = seen[k]
    if (v >= 3) {
      score = 5
      reasons.push(`字牌：すでに${v}枚見えているので残りは${4 - v}枚。当たるのは単騎待ちくらいです`)
    } else if (v === 2) {
      score = 15
      reasons.push('字牌：すでに2枚見えているので残りは2枚。当たるのはシャンポン待ちか単騎待ちだけです')
    } else {
      const yakuhai = isDragon(k) || k === 27 + s.roundWind || k === 27 + ((target - s.dealer + 4) % 4)
      score = v === 1 ? 25 : 35
      if (yakuhai) score += 5
      reasons.push(
        v === 1
          ? '字牌：1枚見えています。字牌はスジもカベもなく、シャンポン待ち・単騎待ちで当たります'
          : '字牌：まだ1枚も見えていません。字牌はスジもカベもなく、シャンポン待ち・単騎待ちで当たります',
      )
      if (yakuhai) reasons.push('役牌（この人にとっての）なので、さらに持っていて待つ人が多めです')
      if (v <= 1) terms.push('スジ', 'カベ')
    }
  } else {
    const n = numOf(k)
    const base = k - (n - 1)
    const suit = SUIT_READING[Math.floor(k / 9)]
    const nm = (num: number) => kindLabel(base + num - 1)
    const sujiText = (num: number) => ['1-4-7（イースーチー）', '2-5-8（リャンウーパー）', '3-6-9（サンローキュー）'][(num - 1) % 3]
    const pairName = (a: number, b: number) => `${NUM_READING[a - 1]}${NUM_READING[b - 1]}${suit}`
    const isSafe = (num: number) => safe.has(base + num - 1)
    const blocked = (num: number) => seen[base + num - 1] >= 4
    // 両面待ちの形：下側 (n-2,n-1) を持っていると n-3 と n を待つ。上側 (n+1,n+2) を持っていると n と n+3 を待つ。
    const lowShape = `${pairName(n - 2, n - 1)}の形で${nm(n - 3)}・${nm(n)}待ち`
    const upShape = `${pairName(n + 1, n + 2)}の形で${nm(n)}・${nm(n + 3)}待ち`
    let open = 0
    let remain = ''
    let suji = 0
    let kabe = 0
    if (n - 3 >= 1) {
      if (isSafe(n - 3)) {
        suji++
        reasons.push(`スジ：${nm(n - 3)}が捨てられている（${sujiText(n)}のスジ）ので、「${lowShape}」はありえません`)
      } else if (blocked(n - 1) || blocked(n - 2)) {
        kabe++
        const w = blocked(n - 1) ? n - 1 : n - 2
        reasons.push(`カベ：${nm(w)}が4枚とも見えているので、「${lowShape}」はありえません`)
      } else {
        open++
        remain = lowShape
      }
    }
    if (n + 3 <= 9) {
      if (isSafe(n + 3)) {
        suji++
        reasons.push(`スジ：${nm(n + 3)}が捨てられている（${sujiText(n)}のスジ）ので、「${upShape}」はありえません`)
      } else if (blocked(n + 1) || blocked(n + 2)) {
        kabe++
        const w = blocked(n + 1) ? n + 1 : n + 2
        reasons.push(`カベ：${nm(w)}が4枚とも見えているので、「${upShape}」はありえません`)
      } else {
        open++
        remain = remain ? `${remain}」か「${upShape}` : upShape
      }
    }
    if (suji) terms.push('スジ')
    if (kabe) terms.push('カベ')
    // スジもカベも使えない牌：その意味を知りたい人のために解説を開けるようにする
    if (suji + kabe === 0) terms.push('スジ', 'カベ')
    // 待ちの種類ごとに、当たる可能性を数える（スジ・カベで否定できるのは両面の片側だけ）
    const ws: WaitPossibility[] = []
    const unseen = 4 - seen[k]
    const sideOk = (num: number) => num >= 1 && num <= 9
    // 両面（下側・上側）／辺張（12→3、89→7）
    if (n >= 3) {
      const isPen = n === 3
      const deny = isPen ? blocked(1) || blocked(2) : isSafe(n - 3) || blocked(n - 1) || blocked(n - 2)
      const one = !deny && (seen[base + n - 2] === 3 || seen[base + n - 3] === 3)
      ws.push({ type: isPen ? '辺張' : '両面', possible: !deny, why: deny ? (isPen ? 'カベ' : isSafe(n - 3) ? 'スジ' : 'カベ') : one ? 'ワンチャンス' : undefined })
    }
    if (n <= 7) {
      const isPen = n === 7
      const deny = isPen ? blocked(8) || blocked(9) : isSafe(n + 3) || blocked(n + 1) || blocked(n + 2)
      const one = !deny && (seen[base + n] === 3 || seen[base + n + 1] === 3)
      ws.push({ type: isPen ? '辺張' : '両面', possible: !deny, why: deny ? (isPen ? 'カベ' : isSafe(n + 3) ? 'スジ' : 'カベ') : one ? 'ワンチャンス' : undefined })
    }
    // 嵌張（n-1, n+1 を持っている）
    if (sideOk(n - 1) && sideOk(n + 1)) {
      const deny = blocked(n - 1) || blocked(n + 1)
      ws.push({ type: '嵌張', possible: !deny, why: deny ? 'カベ' : undefined })
    }
    ws.push({ type: 'シャンポン', possible: unseen >= 2, why: unseen >= 2 ? undefined : `${seen[k]}枚見えている` })
    ws.push({ type: '単騎', possible: unseen >= 1, why: unseen >= 1 ? undefined : '4枚見えている' })
    const terminal = n === 1 || n === 9
    score = 0
    for (const w of ws) {
      if (!w.possible) continue
      let v = WAIT_WEIGHT[w.type]
      if (w.why === 'ワンチャンス') v *= 0.5
      if (w.type === 'シャンポン' && terminal) v *= 1.4
      if (w.type === 'シャンポン' && unseen === 2) v *= 0.6
      score += v
    }
    score = Math.round(score)
    if (open === 2) reasons.push(`スジもカベもない真ん中の牌です。「${remain}」の2通りで当たります`)
    else if (open === 1 && suji + kabe > 0) reasons.push(`ただし「${remain}」の可能性は残っているので、まだ安全とは言えません`)
    else if (open === 1) reasons.push(`スジもカベもありません。「${remain}」で当たります`)
    else reasons.push('両面待ちでは当たらない形です（辺張・嵌張・シャンポン・単騎では当たる可能性が残ります）')
    if (ws.some((w) => w.why === 'ワンチャンス')) reasons.push('ワンチャンス：両面の形に必要な牌が3枚見えているので、両面待ちの可能性は低め（ゼロではありません）')
    reasons.push(waitSummary(ws))
    // リーチ宣言牌の近く（またぎ・裏スジの目安。決めつけない）
    const tp = s.players[target]
    if (tp.riichi && tp.riichiIndex >= 0) {
      const rk = kindOf(tp.discards[tp.riichiIndex].tile)
      if (!isHonor(rk) && Math.floor(rk / 9) === Math.floor(k / 9) && rk !== k && Math.abs(numOf(rk) - n) <= 2 && score > 0) {
        score += 4
        reasons.push(`リーチ宣言牌（${kindLabel(rk)}）の近くの牌です。またぎスジ・裏スジは、少しだけ危険度を上げる目安です`)
      }
    }
    ;(reasonsWaits as { v?: WaitPossibility[] }).v = ws
    void remain
    void open
  }
  const doraCount = doras.filter((d) => d === k).length
  if (doraCount > 0) {
    score += 10
    reasons.push('ドラです。当たると点数が高くなります')
  }
  if (isHonor(k)) {
    const unseen = 4 - seen[k]
    reasonsWaits.v = [
      { type: 'シャンポン', possible: unseen >= 2, why: unseen >= 2 ? undefined : `${seen[k]}枚見えている` },
      { type: '単騎', possible: unseen >= 1 },
    ]
    // 終盤の生牌（まだ1枚も見えていない字牌）は、持たれている可能性が高い
    if (seen[k] === 0 && s.players[target].discards.length >= 12) {
      score += 5
      reasons.push('終盤の生牌（ションパイ）：まだ1枚も見えていない字牌は、相手が対子で持っていることがあります')
    }
  }
  score = Math.max(1, Math.min(100, score))
  return { score, label: dangerLabel(score), reasons, terms, waits: reasonsWaits.v }
}

/** すべての脅威に対する危険度（一番危ない相手の値） */
export function tileDanger(s: GameState, viewer: number, k: Kind, ths = threats(s, viewer)): Danger & { target: number | null } {
  if (ths.length === 0) return { score: 0, label: '現物', reasons: [], terms: [], target: null }
  const seen = seenCounts(s, viewer)
  let worst: (Danger & { target: number | null }) | null = null
  for (const t of ths) {
    const d = dangerVs(s, k, t.seat, seen)
    const weighted = { ...d, score: Math.round(d.score * t.weight), target: t.seat }
    weighted.label = dangerLabel(weighted.score)
    if (d.score === 0) weighted.label = '現物'
    if (!worst || weighted.score > worst.score) worst = weighted
  }
  // 複数のリーチ者すべてに現物なら現物
  return worst!
}

/** ある相手（target）に対する危険度（重みをかける前）。押し引きの計算で、相手ごとに使う */
export function dangerAgainst(s: GameState, viewer: number, k: Kind, target: number): Danger {
  return dangerVs(s, k, target, seenCounts(s, viewer))
}
