// 【04 待ち・多面張】
import { shantenDetail } from '../../engine/shanten'
import { suitOf, type Kind } from '../../engine/tiles'
import { counts13, myDiscardKinds } from '../analyze'
import { CATALOG } from '../catalog'
import { kindText, waitName, waitShapes } from '../hand'
import type { CoachRule } from '../types'
import { valueWaits } from '../win'
import { calc, heur, mk, rule } from './common'

/** 一覧の 04-001〜050 の部分形（例: "2345" → 待ち 2・5） */
interface WaitPattern {
  id: string
  pattern: string
  waits: number[]
  max: number
}
const WAIT_PATTERNS: WaitPattern[] = CATALOG.filter((c) => c.group === '04')
  .map((c) => {
    const m = c.text.match(/^(\d+) → ([\d・]+)待ち、最大(\d+)枚/)
    return m ? { id: c.id, pattern: m[1], waits: m[2].split('・').map(Number), max: Number(m[3]) } : null
  })
  .filter((x): x is WaitPattern => x !== null)

const DESC: Record<string, string> = {
  多面張: '3種類以上の牌で和了れる待ちです。',
  ノベタン: '4枚の連続形（例：2345）の両端で和了れる単騎待ちです。両面ではないので平和の条件は満たしません。',
  両面: '2種類の牌で和了れる、基本の良い待ちです。',
  シャンポン: '2つの対子のどちらかが刻子になれば和了れる待ちです。',
  嵌張: '真ん中の1種類だけで和了れる待ちです。',
  辺張: '端の1種類だけで和了れる待ちです。',
  単騎: '雀頭の1枚を待つ待ちです。待つ牌を選びやすいのが特徴です。',
  複合: 'いくつかの待ちの形が組み合わさった待ちです。',
}

// MJ-04-001〜056
const waitRule: CoachRule = {
  id: 'eff.wait',
  category: '多面張・ノベタン・亜両面',
  difficulty: 2,
  importance: 3,
  timings: ['discard', 'tenpai', 'manual'],
  condition: '自分の手がテンパイしたとき、待ちの形・和了できる牌（役の有無・ロン/ツモ）・フリテン・残り枚数を示す',
  exceptions: '残り枚数は見えていない牌の上限で、山に残っている確定数ではない',
  cooldown: 2,
  catalogIds: CATALOG.filter((c) => c.group === '04').map((c) => c.id),
  detect(ctx) {
    const v = ctx.view
    const c = counts13(ctx)
    if (!c) return null
    const det = shantenDetail(c.slice(), v.myMeldCount)
    if (det.best !== 0) return null
    const ws = waitShapes(c.slice(), v.myMeldCount, v.visibleOutside)
    if (ws.length === 0) return null
    const name = waitName(ws)
    const total = ws.reduce((a, b) => a + b.left, 0)
    const own = myDiscardKinds(ctx)
    const furiten = ws.some((w) => own.has(w.kind)) || v.furitenTemp || v.furitenRiichi
    const ids: string[] = ['MJ-04-056']
    const explain = [rule(DESC[name] ?? ''), ...ws.map((w) => calc(`${kindText(w.kind)}：${w.shapes.join('・') || '和了形'}（残り${w.left}枚）`))]
    // 一覧の部分形と一致するか（その色の部分が例と同じ形で、待ちも一致）
    const waitKinds = ws.map((w) => w.kind)
    if (waitKinds.every((k) => k < 27) && new Set(waitKinds.map(suitOf)).size === 1) {
      const s = suitOf(waitKinds[0])
      let part = ''
      for (let n = 0; n < 9; n++) part += String(n + 1).repeat(c[s * 9 + n])
      const nums = waitKinds.map((k) => (k % 9) + 1)
      const hit = WAIT_PATTERNS.find((p) => p.pattern === part && JSON.stringify(p.waits) === JSON.stringify(nums))
      if (hit) {
        ids.push(hit.id)
        explain.push(rule(`一覧の形「${hit.pattern} → ${hit.waits.join('・')}待ち」です（他に見えている牌がなければ最大${hit.max}枚）。`))
      }
      // 053：刻子を含む多面張
      if (ws.length >= 3 && Array.from({ length: 9 }, (_, n) => c[s * 9 + n]).some((x) => x >= 3)) {
        ids.push('MJ-04-053')
        explain.push(rule('刻子を含む多面張です。刻子を雀頭や順子に組み替える分け方をすべて調べて、待ちを出しています。'))
      }
      // 054：純正九蓮宝燈
      if (part === '1112345678999' && v.closed && v.myMeldCount === 0) {
        ids.push('MJ-04-054')
        explain.push(rule('1112345678999 の9面待ち（純正九蓮宝燈の形）です。門前・同じ色だけで成立します。'))
      }
    }
    if (name === 'ノベタン') ids.push('MJ-04-051')
    if (ws.some((w) => w.shapes.includes('単騎') && w.shapes.length >= 2)) {
      ids.push('MJ-04-052')
      explain.push(rule('同じ和了牌でも、両面・単騎など複数の分け方ができます。点数は和了牌ごとに一番高くなる分け方で計算されます。'))
    }
    if (v.myMeldCount === 0 && det.kokushi === 0) {
      ids.push('MJ-04-055')
      explain.push(rule(ws.length === 13 ? '国士無双の13面待ちです（么九牌13種が1枚ずつそろっている）。' : `国士無双の単騎待ちです（${ws.map((w) => kindText(w.kind)).join('・')}）。`))
    }
    // 056：和了形としての待ち／役のあるロン／ツモ／フリテン を分けて表示
    const closedKinds: Kind[] = []
    c.forEach((n, k) => { for (let i = 0; i < n; i++) closedKinds.push(k) })
    const vals = valueWaits(v, closedKinds, waitKinds)
    const ronOk = vals.filter((x) => x.ron).map((x) => kindText(x.kind))
    const tsumoOk = vals.filter((x) => x.tsumo).map((x) => kindText(x.kind))
    const numbers = [
      calc(`待ちの残り枚数：合計${total}枚（自分から見えていない枚数。山に残っている確定数ではありません）`),
      rule(`役があってロンできる牌：${ronOk.length ? ronOk.join('・') : 'なし'}${furiten ? '（ただしフリテンのためロン不可）' : ''}`),
      rule(`ツモで和了れる牌：${tsumoOk.length ? tsumoOk.join('・') : 'なし'}`),
    ]
    const best = vals.filter((x) => x.ron).sort((a, b) => b.ronPoints - a.ronPoints)[0]
    if (best) numbers.push(calc(`ロンの最高：${kindText(best.kind)} で ${best.ron!.han}翻${best.ron!.yakuman ? '' : `${best.ron!.fu}符`} ${best.ronPoints}点（裏ドラ・一発などの未確定分は含まない）`))
    const caution = []
    if (furiten) caution.push(rule('フリテンです（待ちの牌を自分で捨てている、または見逃し）。ロンはできず、役があればツモでは和了れます。'))
    if (ronOk.length === 0 && !v.myRiichi && v.closed) caution.push(rule('今のままでは役がありません。リーチをかけるか、ツモ和了（門前清自摸和）で和了れます。'))
    else if (ronOk.length === 0 && !v.closed) caution.push(rule('役がない待ちです。この形のままでは和了れません。'))
    if (!caution.length) caution.push(heur('残り枚数は他家の手の中にある牌も含みます。実際に山に残っているとは限りません。'))
    return mk(this, {
      category: name === '単騎' ? '単騎待ちの選択' : '多面張・ノベタン・亜両面',
      title: `テンパイ：${name}待ち`,
      importance: furiten ? 5 : this.importance,
      reason: calc(`テンパイしました。待ちは ${ws.map((w) => kindText(w.kind)).join('・')} です。`),
      explain,
      numbers,
      caution,
      highlights: [],
      dedupeKey: `eff.wait:${waitKinds.join(',')}:${furiten}`,
      catalogIds: [...new Set(ids)],
    })
  },
}

export const WAIT_RULES: CoachRule[] = [waitRule]
