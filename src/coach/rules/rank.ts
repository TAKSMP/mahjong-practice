// 【19 順位戦略・オーラス】点数・本場・供託・同点の順位決めを含めて計算する。
// 条件の計算は rule（ルール・計算）、戦略の言い方は heuristic として区別する。
import { kyokuIndexOf } from './rankutil'
import { add, handCands, myRankIn, rankIn, scoresOf, winOutcome, dealInDelta } from '../standing'
import { SEAT_NAME } from '../defense'
import type { CoachLine, CoachRule } from '../types'
import type { CoachView } from '../view'
import { calc, heur, mk, rule } from './common'

const RANK = ['', '1位', '2位', '3位', '4位']

/** 目標の順位に届く最小の和了（候補は基本点の小さい順）。届かなければ null */
function needFor(v: CoachView, target: number, from: number | null) {
  const sc = scoresOf(v)
  for (const c of handCands(v.rules.kiriageMangan)) {
    const o = winOutcome(v, c.base, from)
    if (myRankIn(v, add(sc, o.delta)) <= target) return { cand: c, outcome: o }
  }
  return null
}

const roundLabel = (v: CoachView) => `${['東', '南', '西', '北'][v.roundWind]}${kyokuIndexOf(v) + 1}局`

// ---------- 局開始（19-004〜007） ----------
const startRule: CoachRule = {
  id: 'rank.start',
  category: '順位戦略',
  difficulty: 2,
  importance: 1,
  timings: ['deal', 'manual'],
  condition: '局の開始時に、点数・順位・残りの親番から、その局の方針の目安を示す',
  exceptions: 'オーラスは rank.allLast が扱う。方針は経験則で、順位の最終判断はプレイヤーに任せる',
  cooldown: 4,
  catalogIds: ['MJ-19-004', 'MJ-19-005', 'MJ-19-006', 'MJ-19-007'],
  detect(ctx) {
    const v = ctx.view
    if (v.allLast) return null
    const sc = scoresOf(v)
    const me = sc[0]
    const second = [...sc].sort((a, b) => b - a)[1]
    const lines: CoachLine[] = [calc(`${roundLabel(v)}、あなたは${v.rank}位（${me}点）。${v.rank === 1 ? `2位との差${me - second}点` : `トップとの差${Math.max(...sc) - me}点`}。`)]
    const ids = new Set<string>()
    const total = v.rules.length === 'tonpuu' ? 4 : 8
    const idx = v.roundWind * 4 + kyokuIndexOf(v)
    if (v.roundWind === 0 && v.rules.length === 'hanchan') {
      ids.add('MJ-19-004')
      lines.push(heur('東場：順位よりも、手の期待値（和了率と打点）を中心に打つ場面です。'))
    } else {
      ids.add('MJ-19-004')
      lines.push(heur(`${v.rules.length === 'tonpuu' ? '東風戦' : '南場'}：残りの局が少なくなっています。手の期待値に、順位と残りの親番を加えて考えます。`))
    }
    if (me < v.rules.startPoints - 4000 && idx < total / 2) {
      ids.add('MJ-19-005')
      lines.push(heur('序盤の失点は、無理に一度で取り返そうとせず、通常の期待値で打ちます。'))
    } else if (v.rank === 1 && idx < total / 2) {
      ids.add('MJ-19-005')
      lines.push(heur('トップ目でも、序盤から過度に降りる必要はありません。'))
    }
    // 残りの親番
    const myPos = (0 - v.startDealer + 4) % 4
    let left = 0
    for (let j = idx + (v.isDealer ? 0 : 1); j < total; j++) if (j % 4 === myPos) left++
    ids.add('MJ-19-006')
    lines.push(calc(`あなたの残りの親番：${left}回${v.isDealer ? '（今の親番を含む）' : ''}。${v.isDealer ? '親は連荘で次の局も続けられるため、和了の価値が高い番です。' : ''}`))
    if (v.rank === 4 && left <= 1) lines.push(heur('ラス目で残りの親番が少ない場合は、親番をどう使うかも、順位を上げる手段になります。'))
    if (idx === total - 2) lines.push(heur(`次がオーラスです。この局の結果で、オーラスの順位条件が変わります（${RANK[v.rank]}からのスタート）。`))
    const lead = me - second
    if (v.rank === 1 && lead >= 12000) {
      ids.add('MJ-19-007')
      lines.push(heur('大差のトップです。高打点より、安い和了でも局を進める価値が大きくなります（差の大きさは目安です）。'))
    } else if (v.rank === 4) {
      ids.add('MJ-19-007')
      const third = [...sc].sort((a, b) => b - a)[2]
      lines.push(heur(`ラス目です。3位との差は${third - me}点。必要な打点と、和了までの速さを両方見て手を選びます。`))
    }
    return mk(this, {
      title: `${roundLabel(v)}の方針`,
      reason: calc('局の開始時の点数と順位から、方針の目安を示します。'),
      explain: lines,
      caution: [heur('方針は目安です。実際の手牌の価値と、場の状況を見て最終判断します。')],
      dedupeKey: `rank.start:${v.roundNo}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- オーラス（19-008〜013） ----------
const allLastRule: CoachRule = {
  id: 'rank.allLast',
  category: 'オーラスの逆転条件',
  difficulty: 2,
  importance: 4,
  timings: ['allLast', 'manual'],
  condition: 'オーラスの開始時に、順位を上げる条件（ツモ・直撃・ほかの人からのロン）、放銃の影響、ノーテン罰符の影響を、本場・供託・同点も含めて示す',
  exceptions: '親の連荘・延長（西入）など、終了条件はルール設定に従う。ほかの人の和了・テンパイは見えない',
  cooldown: 0,
  catalogIds: ['MJ-19-008', 'MJ-19-009', 'MJ-19-010', 'MJ-19-011', 'MJ-19-012', 'MJ-19-013'],
  detect(ctx) {
    const v = ctx.view
    if (!v.allLast) return null
    const sc = scoresOf(v)
    const ids = new Set(['MJ-19-010'])
    const lines: CoachLine[] = [calc(`オーラス：あなたは${v.rank}位（${sc[0]}点）。${v.honba ? `${v.honba}本場、` : ''}供託${v.riichiSticks}本（${v.riichiSticks * 1000}点）。同点は最初の親に近い席が上位です。`)]
    if (v.honba || v.riichiSticks) ids.add('MJ-19-011')
    const targets = [...new Set([v.rank - 1, 1].filter((t) => t >= 1 && t < v.rank))]
    const numbers: CoachLine[] = []
    let cheapest: { label: string; rank: number } | null = null
    if (!targets.length) lines.push(calc('すでにトップです。逆転される条件と、守り方を確認します。'))
    for (const t of targets) {
      numbers.push(calc(`${RANK[t]}に上がる条件（和了の点数は本場・供託を含めて計算）：`))
      const tsumo = needFor(v, t, null)
      numbers.push(calc(`　ツモ：${tsumo ? `${tsumo.cand.label}（${tsumo.outcome.text}）以上` : '不可能（ツモでも届かない）'}`))
      for (let j = 1; j < 4; j++) {
        const r = needFor(v, t, j)
        numbers.push(calc(`　${SEAT_NAME[j]}からのロン${rankIn(sc, v.startDealer)[j] < v.rank ? '（直撃）' : ''}：${r ? `${r.cand.label}（${r.outcome.text}）以上` : '不可能'}`))
        if (r && (!cheapest || r.cand.base < (needFor(v, t, null)?.cand.base ?? 1e9))) cheapest = { label: r.cand.label, rank: t }
      }
    }
    // 1000点で十分か／必要打点に届かないときの警告（009）
    const sample = handCands(v.rules.kiriageMangan)[0]
    if (v.rank > 1) {
      let best = v.rank
      let bestFrom: number | null = null
      for (const from of [null, 1, 2, 3] as (number | null)[]) {
        const r = myRankIn(v, add(sc, winOutcome(v, sample.base, from).delta))
        if (r < best) (best = r, bestFrom = from)
      }
      ids.add('MJ-19-009')
      if (best < v.rank) lines.push(heur(`最小の和了（${sample.label}）でも、${bestFrom === null ? 'ツモなら' : `${SEAT_NAME[bestFrom]}からのロンなら`}${RANK[best]}になります。無理に高い手を狙わず、速さを優先する価値があります。`))
      else lines.push(heur(`最小の和了（${sample.label}）では、順位は${RANK[v.rank]}のままです。必要な打点に届かない和了では、順位が変わりません。`))
    } else {
      ids.add('MJ-19-009')
      lines.push(heur('トップを守る場面です。和了できるなら、安い手でも終局につながります（連荘・延長の条件を確認）。'))
    }
    if (v.rank === 1 || v.rank >= 2) ids.add('MJ-19-008')
    // 放銃（012）
    ids.add('MJ-19-012')
    const dealIn: string[] = []
    for (let j = 1; j < 4; j++) {
      for (const base of [1000, 2000]) {
        const r = myRankIn(v, add(sc, dealInDelta(v, j, base)))
        dealIn.push(`${SEAT_NAME[j]}の${base === 2000 ? '満貫' : '1000点（30符1翻）'}に放銃：${RANK[r]}`)
      }
    }
    numbers.push(calc(`放銃したときの自分の順位：${dealIn.join('／')}`))
    if (v.rank === 1) lines.push(heur('トップ：放銃のリスクが最も大きい立場です。2位の和了に当たる牌を避けます。'))
    else if (v.rank === 2) lines.push(heur('2着：トップへの挑戦と、3着以下に落ちるリスクを比べます。'))
    else if (v.rank === 3) lines.push(heur('3着：ラス目への放銃を避けつつ、2着以上を目指せるか確認します。'))
    else lines.push(heur('ラス目：順位を上げる条件に届く打点と、速さの両方を見ます。'))
    // ノーテン罰符（013）
    ids.add('MJ-19-013')
    const pat = (mine: boolean, others: boolean) => {
      const n = (mine ? 1 : 0) + (others ? 3 : 0)
      const d = [0, 1, 2, 3].map((s) => ((s === 0 ? mine : others) ? (n === 0 || n === 4 ? 0 : 3000 / n) : n === 0 || n === 4 ? 0 : -3000 / (4 - n)))
      return RANK[myRankIn(v, add(sc, d))]
    }
    numbers.push(calc(`流局のとき（テンパイ料の総額は3000点）：自分だけテンパイ→${pat(true, false)}／自分だけノーテン→${pat(false, true)}／全員同じ状態→順位の変化なし。ほかの人のテンパイは見えないので、実際は組み合わせで変わります。`))
    return mk(this, {
      title: 'オーラスの順位条件',
      importance: 4,
      reason: calc(`${roundLabel(v)}（オーラス）：${RANK[v.rank]}からの条件を計算しました。`),
      explain: lines,
      numbers,
      caution: [
        rule(`親の連荘・延長・西入など、終了の条件はルール設定に従います（アガリやめ：${v.rules.agariYame ? 'あり' : 'なし'}、西入：${v.rules.westRound ? 'あり' : 'なし'}）。`),
        heur('他家の手牌・テンパイは見えません。ここでの計算は、見えている点数と状況のみで行っています。'),
      ],
      dedupeKey: `rank.allLast:${v.roundNo}:${v.honba}:${sc.join(',')}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 和了後の順位変化（19-001〜003） ----------
const winRankRule: CoachRule = {
  id: 'rank.win',
  category: '順位戦略',
  difficulty: 2,
  importance: 3,
  timings: ['win'],
  condition: '自分が和了した（または放銃した）とき、点差の縮み方と順位の変化を示す',
  exceptions: '複数人の和了（ダブロン）では最初の和了のみ扱う',
  cooldown: 0,
  catalogIds: ['MJ-19-001', 'MJ-19-002', 'MJ-19-003', 'MJ-19-015'],
  detect(ctx) {
    const v = ctx.view
    const r = v.result
    if (!r || r.type !== 'win' || !r.wins.length) return null
    const w = r.wins[0]
    const mine = w.winner === 0
    const dealtIn = w.from === 0
    if (!mine && !dealtIn) return null
    const before = r.scoresBefore
    const after = before.map((s, i) => s + r.scoreDelta[i])
    const rb = rankIn(before, v.startDealer)[0]
    const ra = rankIn(after, v.startDealer)[0]
    const ids = new Set(['MJ-19-001'])
    const lines: CoachLine[] = []
    const base = w.result.base
    const pay = (a: number) => Math.abs(a)
    if (mine) {
      lines.push(calc(`和了：${w.from === null ? 'ツモ' : `${SEAT_NAME[w.from]}からのロン`}。順位 ${RANK[rb]} → ${RANK[ra]}。`))
      for (let j = 1; j < 4; j++) {
        const gapB = before[0] - before[j]
        const gapA = after[0] - after[j]
        lines.push(calc(`${SEAT_NAME[j]}との点差：${gapB >= 0 ? '+' : ''}${gapB} → ${gapA >= 0 ? '+' : ''}${gapA}（${Math.abs(gapA - gapB)}点縮む／広がる）`))
      }
      lines.push(rule('ロン和了では、放銃した相手との差は和了点の2倍動きます（自分が増え、相手が減るため）。ほかの相手との差は和了点の分だけ動きます。ツモでは、全員から少しずつ受け取ります。供託・本場は別に加わります。'))
      const ron = w.from !== null ? pay(r.scoreDelta[w.from]) : 0
      if (w.from !== null && [3900, 5800, 8000, 12000, 7700].includes(ron - v.honba * 300)) ids.add('MJ-19-002')
      if (w.from === null && base >= 2000) ids.add('MJ-19-003')
      if (w.from !== null && base >= 2000) ids.add('MJ-19-002')
    } else {
      lines.push(calc(`放銃：${SEAT_NAME[w.winner]}に${pay(r.scoreDelta[0])}点。順位 ${RANK[rb]} → ${RANK[ra]}。`))
      // 放銃した牌が、その時点で見えていた情報で防げたか
      ids.add('MJ-19-015')
      lines.push(heur('放銃を振り返る：その時点で見えていた情報（現物・スジ・壁・リーチ後の巡目）で、より安全な牌があったか、確認してみましょう。結果ではなく、判断した時点の情報で評価します。'))
      ids.add('MJ-19-016')
    }
    return mk(this, {
      title: mine ? '和了による順位・点差の変化' : '放銃による順位の変化',
      importance: mine ? 2 : 3,
      reason: calc(mine ? '自分の和了で、順位と点差がどう動いたかを示します。' : '放銃で動いた順位と、振り返りの観点を示します。'),
      explain: lines,
      dedupeKey: `rank.win:${v.roundNo}:${w.winner}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 対局終了（19-014 / 016） ----------
const endRule: CoachRule = {
  id: 'rank.end',
  category: '順位戦略',
  difficulty: 1,
  importance: 2,
  timings: ['gameEnd'],
  condition: '対局終了時に、最終順位の評価と、復習の観点を示す',
  exceptions: '段位ポイントの配分は、採用しているルール（ウマ・オカ）に従う',
  cooldown: 0,
  catalogIds: ['MJ-19-014', 'MJ-19-015', 'MJ-19-016'],
  detect(ctx) {
    const v = ctx.view
    const sc = scoresOf(v)
    const rk = rankIn(sc, v.startDealer)
    const lines: CoachLine[] = [calc(`最終順位：${RANK[rk[0]]}（${sc[0]}点）。ウマ ${v.rules.uma[0]}-${v.rules.uma[1]}、オカ ${v.rules.oka ? 'あり' : 'なし'}。`)]
    lines.push(rule('段位ポイントなどの配分は、実際に採用するルールに従います。'))
    lines.push(heur('復習では、回避できた放銃、安手ノーテンからの押し、鳴き過ぎ、親リーチ・2軒リーチへの対応を優先して振り返ります。'))
    return mk(this, {
      title: '対局の振り返り',
      reason: calc('対局が終わりました。'),
      explain: lines,
      caution: [heur('正しい判断でも失点することがあります。結果ではなく、その時点で見えていた情報で評価します。')],
      dedupeKey: `rank.end:${v.roundNo}`,
      catalogIds: ['MJ-19-014', 'MJ-19-015', 'MJ-19-016'],
    })
  },
}

export const RANK_RULES: CoachRule[] = [startRule, allLastRule, winRankRule, endRule]
