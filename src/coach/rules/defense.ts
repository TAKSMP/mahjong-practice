// 第4段階：【11 スジ】【12 壁】【13 現物】【14 危険牌 001〜003】【16 残りスジ 001〜003】【15 ベタオリ 013〜018】
// 確定：現物（その相手にロンされない）、成立しない待ちの否定。それ以外の安全度は経験則（断定しない）。
import { shanten } from '../../engine/shanten'
import { isDragon, isHonor, kindOf, numOf, suitOf, type Kind } from '../../engine/tiles'
import { countsOf, decompose, kindText, kindsText } from '../hand'
import {
  genbutsuKinds,
  honorSeen,
  passedAfterRiichi,
  safetyScore,
  SEAT_NAME,
  sequenceChance,
  sujiState,
  threats,
  wallKinds,
} from '../defense'
import type { CoachLine, CoachRule, Highlight } from '../types'
import type { CoachView } from '../view'
import { calc, heur, mk, rule } from './common'

const DEF_TIMINGS: CoachRule['timings'] = ['otherRiichi', 'manual']
const handKinds = (v: CoachView) => [...new Set(v.handKinds)].sort((a, b) => a - b)
const riichiSeats = (v: CoachView) => threats(v).riichi
const NAMES = SEAT_NAME
const isYakuhai = (v: CoachView, k: Kind) => isDragon(k) || k === 27 + v.roundWind || k === 27 + v.seatWind

// ---------- 現物（13-001〜004 / 010 / 011） ----------
const genbutsuRule: CoachRule = {
  id: 'def.genbutsu',
  category: '現物・安全牌',
  difficulty: 1,
  importance: 3,
  timings: DEF_TIMINGS,
  condition: '他家がリーチしているとき、手牌のうちその相手の現物（ロンされない牌）を示す',
  exceptions: '自分がリーチ中は対象外',
  cooldown: 3,
  catalogIds: ['MJ-13-001', 'MJ-13-002', 'MJ-13-003', 'MJ-13-004', 'MJ-13-010', 'MJ-13-011'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const hk = handKinds(v)
    const ids = new Set(['MJ-13-001'])
    const lines: CoachLine[] = [rule('相手の捨て牌にある牌（現物）では、その相手にロンされません（フリテンのため）。')]
    const highlights: Highlight[] = []
    const per = rs.map((seat) => {
      const g = genbutsuKinds(v, seat)
      const passed = passedAfterRiichi(v, seat)
      const own = new Set(v.players[seat].discards.map((d) => d.kind))
      const inHand = hk.filter((k) => g.has(k))
      const viaPass = inHand.filter((k) => !own.has(k) && passed.has(k))
      if (viaPass.length) {
        ids.add('MJ-13-002')
        ids.add('MJ-13-010')
      }
      lines.push(rule(`${NAMES[seat]}の現物：${inHand.length ? kindsText(inHand) : 'なし'}${viaPass.length ? `（${kindsText(viaPass)} はリーチ後に他家が切って通った牌）` : ''}`))
      highlights.push({ role: 'safe', where: 'river', tiles: v.players[seat].discards.filter((d) => hk.includes(d.kind)).map((d) => d.tile) })
      return { seat, g, inHand }
    })
    if (rs.length >= 2) {
      ids.add('MJ-13-003')
      ids.add('MJ-13-004')
      const common = hk.filter((k) => per.every((p) => p.g.has(k)))
      lines.push(rule(`リーチが${rs.length}人います。1人の現物は、もう1人への安全を保証しません。`))
      lines.push(rule(`全員に共通の現物：${common.length ? kindsText(common) : 'なし'}`))
      highlights.push({ role: 'safe', where: 'hand', kinds: common })
    } else highlights.push({ role: 'safe', where: 'hand', kinds: per[0].inHand })
    const melded = threats(v).melded
    if (melded.length) {
      ids.add('MJ-13-011')
      lines.push(heur(`${melded.map((s) => NAMES[s]).join('・')}は2副露以上で、待ちが変わる可能性があります。以前に通った牌でも、ずっと安全とは限りません（リーチしていない相手の現物は、その時点の自分の捨て牌だけが確定です）。`))
    }
    return mk(this, {
      title: '現物（安全牌）を確認',
      reason: rule(`${rs.map((s) => NAMES[s]).join('・')}がリーチしています。`),
      explain: lines,
      highlights,
      dedupeKey: `def.genbutsu:${rs.join(',')}:${hk.join(',')}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- スジ（11-001〜008 / 014） ----------
const sujiRule: CoachRule = {
  id: 'def.suji',
  category: 'スジ・裏スジ・またぎスジ・間四軒',
  difficulty: 1,
  importance: 2,
  timings: DEF_TIMINGS,
  condition: '他家がリーチしているとき、手牌の数牌がスジ（両面待ちを否定できる牌）かどうかを示す',
  exceptions: 'スジは両面待ちだけを否定する。嵌張・辺張・シャンポン・単騎には当たりうる',
  cooldown: 3,
  catalogIds: ['MJ-11-001', 'MJ-11-002', 'MJ-11-003', 'MJ-11-004', 'MJ-11-005', 'MJ-11-006', 'MJ-11-007', 'MJ-11-008', 'MJ-11-014'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const seat = rs[0]
    const g = genbutsuKinds(v, seat)
    const nums = handKinds(v).filter((k) => !isHonor(k) && !g.has(k))
    if (!nums.length) return null
    const ids = new Set(['MJ-11-001', 'MJ-11-006', 'MJ-11-014'])
    const lines: CoachLine[] = []
    const sujiKinds: Kind[] = []
    for (const k of nums) {
      const st = sujiState(k, g)
      const n = numOf(k)
      let why = ''
      if (st.state === 'スジ') {
        ids.add('MJ-11-002')
        why = `${kindText(n <= 3 ? k + 3 : k - 3)}が現物なので、${kindText(k)}の両面待ちはありません`
        sujiKinds.push(k)
        if (n === 1 || n === 9) ids.add('MJ-11-007')
        if (n === 3 || n === 7) ids.add('MJ-11-008')
      } else if (st.state === '両スジ') {
        ids.add('MJ-11-003')
        why = `${kindText(k - 3)}と${kindText(k + 3)}が現物（中スジ）なので、両面の2方向とも否定できます`
        sujiKinds.push(k)
      } else if (st.state === '片スジ') {
        ids.add('MJ-11-004')
        why = `${kindText(st.upDenied ? k + 3 : k - 3)}だけが現物で、反対側の両面（${st.upDenied ? `${kindText(k - 2)}${numOf(k - 1)}` : `${kindText(k + 1)}${numOf(k + 2)}`}の形）は残ります`
      } else {
        ids.add('MJ-11-005')
        why = st.state === '両無スジ' ? '両面待ちが2方向とも残る（両無スジ）' : '両面待ちが1方向残る（無スジ）'
      }
      lines.push(rule(`${kindText(k)}：${st.state} — ${why}`))
    }
    const caution: CoachLine[] = [rule('スジは両面待ちにだけ効きます。嵌張・辺張・シャンポン・単騎には当たります。')]
    if (ids.has('MJ-11-007')) caution.push(rule('スジの1・9は嵌張・辺張にも当たりませんが、シャンポン・単騎（国士）には当たります。'))
    if (ids.has('MJ-11-008')) caution.push(rule('スジの3・7は辺張（12・89の形）に当たることがあります。'))
    caution.push(rule('現物がある場合は、スジの推測より現物（確定情報）を優先します。'))
    return mk(this, {
      title: `スジ（${NAMES[seat]}のリーチ）`,
      reason: rule(`${NAMES[seat]}の現物から、手牌の数牌の両面待ちの可能性を調べました。スジは各色 14・25・36・47・58・69 の6本、3色で18本です。`),
      explain: lines,
      caution,
      highlights: [{ role: 'suji', where: 'hand', kinds: sujiKinds }],
      dedupeKey: `def.suji:${seat}:${nums.join(',')}:${[...g].length}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 壁・ノーチャンス・ワンチャンス（12-001〜010） ----------
const kabeRule: CoachRule = {
  id: 'def.kabe',
  category: '壁・ノーチャンス・ワンチャンス',
  difficulty: 2,
  importance: 2,
  timings: DEF_TIMINGS,
  condition: '他家がリーチしているとき、4枚見えている牌（壁）や3枚見えの牌から、手牌の数牌に順子の待ちが成立するかを調べる',
  exceptions: '壁は順子の待ちだけを否定する。単騎・シャンポン・国士は否定しない',
  cooldown: 3,
  catalogIds: ['MJ-12-001', 'MJ-12-002', 'MJ-12-003', 'MJ-12-004', 'MJ-12-005', 'MJ-12-006', 'MJ-12-007', 'MJ-12-008', 'MJ-12-009', 'MJ-12-010'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const walls = wallKinds(v).filter((k) => !isHonor(k))
    const nums = handKinds(v).filter((k) => !isHonor(k))
    const g = genbutsuKinds(v, rs[0])
    const rows = nums
      .filter((k) => !g.has(k))
      .map((k) => ({ k, ch: sequenceChance(v, k), st: sujiState(k, g) }))
      .filter((r) => r.ch.noChance || r.ch.oneChance || r.ch.blockedBy.length)
    if (!rows.length) return null
    const ids = new Set(['MJ-12-006', 'MJ-12-009'])
    if (walls.length) ids.add('MJ-12-001')
    const lines: CoachLine[] = []
    if (walls.length) lines.push(rule(`4枚見えている牌（壁）：${kindsText(walls)}`))
    const blue: Kind[] = []
    for (const r of rows) {
      const n = numOf(r.k)
      if (r.ch.noChance) {
        blue.push(r.k)
        for (const b of r.ch.blockedBy) {
          const bn = numOf(b)
          if (bn === 3 || bn === 7) ids.add('MJ-12-002')
          if (bn === 2 || bn === 8) ids.add('MJ-12-003')
        }
        lines.push(rule(`${kindText(r.k)}：ノーチャンス — ${kindsText(r.ch.blockedBy)} が4枚見えていて、${kindText(r.k)}を待つ順子の形（両面・嵌張・辺張）は成立しません`))
        if (r.st.state === 'スジ' || r.st.state === '両スジ') ids.add('MJ-12-010')
      } else if (r.ch.blockedBy.length) {
        for (const b of r.ch.blockedBy) {
          const bn = numOf(b)
          if ((bn === 4 && n === 2) || (bn === 6 && n === 8)) ids.add('MJ-12-004')
          if (bn === 5 && (n === 3 || n === 7)) ids.add('MJ-12-005')
        }
        lines.push(rule(`${kindText(r.k)}：${kindsText(r.ch.blockedBy)} の壁で、一部の順子の形が否定されます（残る形：${r.ch.possible}/${r.ch.total}）`))
      }
      if (r.ch.oneChance) {
        ids.add('MJ-12-007')
        lines.push(heur(`${kindText(r.k)}：ワンチャンス — 必要な牌が3枚見えていて、最後の1枚を相手が持っていれば待ちは成立します`))
      }
    }
    const caution = [rule('壁は単騎・シャンポン・国士無双の待ちは否定しません。')]
    if (v.turn >= 12 && ids.has('MJ-12-007')) {
      ids.add('MJ-12-008')
      caution.push(heur('終盤のワンチャンスは、最後の1枚が相手の手にある可能性が上がります。過信しないようにします。'))
    }
    if (ids.has('MJ-12-010')) caution.push(heur('スジとノーチャンスが重なる牌は、両面にも順子の愚形にも当たらない形で、比較的安全度が高い候補です。'))
    return mk(this, {
      title: '壁・ノーチャンス・ワンチャンス',
      reason: rule('自分から見えている枚数から、成立しない待ちの形を調べました。'),
      explain: lines,
      caution,
      highlights: [{ role: 'suji', where: 'hand', kinds: blue }],
      dedupeKey: `def.kabe:${rows.map((r) => `${r.k}${r.ch.noChance ? 'n' : r.ch.oneChance ? 'o' : 'b'}`).join(',')}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 字牌（13-005〜009） ----------
const honorRule: CoachRule = {
  id: 'def.honor',
  category: '現物・安全牌',
  difficulty: 1,
  importance: 2,
  timings: DEF_TIMINGS,
  condition: '他家がリーチしているとき、手牌の字牌の安全度を、見えている枚数から示す',
  exceptions: '国士無双の単騎は字牌が何枚見えていても残る',
  cooldown: 3,
  catalogIds: ['MJ-13-005', 'MJ-13-006', 'MJ-13-007', 'MJ-13-008', 'MJ-13-009'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const g = genbutsuKinds(v, rs[0])
    const honors = handKinds(v).filter((k) => isHonor(k) && !g.has(k))
    if (!honors.length) return null
    const c = countsOf(v.handKinds)
    const ids = new Set(['MJ-13-005'])
    const lines: CoachLine[] = [rule('字牌は順子にならないので、両面・嵌張・辺張の待ちには当たりません（当たるのは単騎・シャンポン・国士）。')]
    const green: Kind[] = []
    for (const k of honors) {
      const others = honorSeen(v, k) - c[k]
      let t = `${kindText(k)}：自分の手に${c[k]}枚、ほかに${others}枚見えています。`
      let sure = false
      if (c[k] + others >= 4 && others >= 3) {
        ids.add('MJ-13-006')
        t += '通常の手・七対子には当たりません（国士無双の単騎だけは残ります）。'
        green.push(k)
        sure = true
      } else if (others >= 2) {
        ids.add('MJ-13-007')
        t += 'シャンポン待ちはありえませんが、単騎待ちは残ります。'
        green.push(k)
        sure = true
      } else if (others === 0 && v.turn >= 12 && (isYakuhai(v, k) || v.doraKinds.includes(k))) {
        ids.add('MJ-13-008')
        t += '終盤まで1枚も見えていない（生牌の）役牌・ドラです。注意が必要です。'
      }
      if (c[k] === 3) {
        ids.add('MJ-13-009')
        t += '自分で暗刻なので、何巡かしのげる候補です（ただし1枚目の単騎放銃などは残ります）。'
      }
      lines.push(sure ? rule(t) : heur(t))
    }
    return mk(this, {
      title: '字牌の安全度',
      reason: rule(`${rs.map((s) => NAMES[s]).join('・')}のリーチに対して、手牌の字牌を調べました。`),
      explain: lines,
      highlights: [{ role: 'suji', where: 'hand', kinds: green }],
      dedupeKey: `def.honor:${honors.map((k) => `${k}:${honorSeen(v, k)}`).join(',')}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 危険牌（14-001〜003 / 11-009 / 11-013） ----------
const dangerRule: CoachRule = {
  id: 'def.danger',
  category: '危険牌',
  difficulty: 2,
  importance: 3,
  timings: DEF_TIMINGS,
  condition: '他家がリーチしているとき、手牌の両無スジの4〜6、ドラ・ドラ周辺、宣言牌の周辺、終盤の生牌を示す',
  exceptions: '危険と示すのは警戒材料で、当たり牌だと断定するものではない',
  cooldown: 3,
  catalogIds: ['MJ-14-001', 'MJ-14-002', 'MJ-14-003', 'MJ-11-009', 'MJ-11-013'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const seat = rs[0]
    const g = genbutsuKinds(v, seat)
    const ids = new Set<string>()
    const lines: CoachLine[] = []
    const red = new Set<Kind>()
    const decl = v.players[seat].discards.find((d) => d.riichi)
    for (const k of handKinds(v).filter((x) => !g.has(x))) {
      if (isHonor(k)) {
        if (v.turn >= 12 && honorSeen(v, k) === v.handKinds.filter((x) => x === k).length && (isYakuhai(v, k) || v.doraKinds.includes(k))) {
          ids.add('MJ-14-003')
          red.add(k)
          lines.push(heur(`${kindText(k)}：終盤まで場に1枚も出ていない役牌・ドラです。`))
        }
        continue
      }
      const st = sujiState(k, g)
      if (st.state === '両無スジ') {
        ids.add('MJ-14-001')
        red.add(k)
        lines.push(heur(`${kindText(k)}：両無スジの${numOf(k)}。両面待ちが2方向とも残り、端の牌より当たる形が多い牌です。`))
      }
      const near = v.doraKinds.some((d) => !isHonor(d) && suitOf(d) === suitOf(k) && Math.abs(numOf(d) - numOf(k)) <= 2)
      if (near) {
        ids.add('MJ-14-002')
        red.add(k)
        lines.push(heur(`${kindText(k)}：ドラ${v.doraKinds.includes(k) ? 'そのもの' : 'の周辺'}。ドラを使った形で待たれていると打点が高くなります。`))
      }
      if (decl && !isHonor(decl.kind) && suitOf(decl.kind) === suitOf(k) && Math.abs(numOf(decl.kind) - numOf(k)) <= 2 && k !== decl.kind) {
        ids.add('MJ-14-002')
        red.add(k)
        lines.push(heur(`${kindText(k)}：リーチ宣言牌（${kindText(decl.kind)}）の周辺です。`))
      }
    }
    if (decl && !isHonor(decl.kind)) {
      const n = numOf(decl.kind)
      const suji = [n - 3, n + 3].filter((x) => x >= 1 && x <= 9).map((x) => suitOf(decl.kind) * 9 + x - 1)
      const inHand = suji.filter((k) => v.handKinds.includes(k) && !g.has(k))
      if (inHand.length) {
        ids.add('MJ-11-009')
        lines.push(heur(`${kindsText(inHand)} はリーチ宣言牌 ${kindText(decl.kind)} のスジです。宣言牌のスジは、愚形の「ひっかけ」に当たることがあります。`))
      }
    }
    const doraSuji = v.doraKinds.filter((d) => !isHonor(d)).flatMap((d) => [numOf(d) - 3, numOf(d) + 3].filter((x) => x >= 1 && x <= 9).map((x) => suitOf(d) * 9 + x - 1)).filter((k) => v.handKinds.includes(k) && !g.has(k))
    if (doraSuji.length) {
      ids.add('MJ-11-013')
      lines.push(heur(`${kindsText([...new Set(doraSuji)])} はドラのスジです（ドラを使った両面の待ちに当たる形）。補助的な情報で、危険と確定するものではありません。`))
    }
    if (!lines.length) return null
    return mk(this, {
      title: '危険牌の目安',
      reason: heur(`${NAMES[seat]}のリーチに対して、警戒材料のある手牌を挙げます。`),
      explain: lines,
      caution: [rule('現物は確定で安全です。危険の目安より現物を優先します。'), heur('ここで挙げた牌が当たり牌と決まっているわけではありません。')],
      highlights: [{ role: 'danger', where: 'hand', kinds: [...red] }],
      dedupeKey: `def.danger:${seat}:${[...red].join(',')}:${lines.length}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 裏スジ・またぎスジ・間四軒（11-010〜012） ----------
const readRule: CoachRule = {
  id: 'def.read',
  category: 'スジ・裏スジ・またぎスジ・間四軒',
  difficulty: 3,
  importance: 2,
  timings: ['otherRiichi', 'manual'],
  condition: 'リーチ者の河から、裏スジ・またぎスジ・間四軒の補助情報を示す',
  exceptions: '形の推定に使う補助情報で、確定情報ではない。現物などの確定情報を優先する',
  cooldown: 6,
  catalogIds: ['MJ-11-010', 'MJ-11-011', 'MJ-11-012'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const seat = rs[0]
    const ds = v.players[seat].discards
    const ids = new Set<string>()
    const lines: CoachLine[] = []
    const pairText = (s: number, a: number, b: number) => `${a}${b}${['萬', '筒', '索'][s]}`
    // 裏スジ：序盤（最初の5枚）の数牌
    const URA: Record<number, number[][]> = { 1: [[2, 5]], 2: [[3, 6]], 3: [[4, 7]], 4: [[5, 8]], 5: [[1, 4], [6, 9]], 6: [[2, 5]], 7: [[3, 6]], 8: [[4, 7]], 9: [[5, 8]] }
    const early = ds.slice(0, 5).filter((d) => !isHonor(d.kind) && !d.tsumogiri)
    if (early.length) {
      ids.add('MJ-11-010')
      lines.push(heur(`裏スジ（序盤の手出し）：${early.map((d) => `${kindText(d.kind)}→${URA[numOf(d.kind)].map(([a, b]) => pairText(suitOf(d.kind), a, b)).join('/')}`).join('、')}`))
    }
    // またぎスジ：リーチ宣言牌
    const MATAGI: Record<number, number[][]> = { 2: [[1, 4]], 3: [[1, 4], [2, 5]], 4: [[2, 5], [3, 6]], 5: [[3, 6], [4, 7]], 6: [[4, 7], [5, 8]], 7: [[5, 8], [6, 9]], 8: [[6, 9]] }
    const decl = ds.find((d) => d.riichi)
    if (decl && !isHonor(decl.kind) && MATAGI[numOf(decl.kind)]) {
      ids.add('MJ-11-011')
      lines.push(heur(`またぎスジ（宣言牌 ${kindText(decl.kind)}）：${MATAGI[numOf(decl.kind)].map(([a, b]) => pairText(suitOf(decl.kind), a, b)).join('/')}`))
    }
    // 間四軒：同じ色で 1と6 → 25 など
    const kinds = new Set(ds.map((d) => d.kind))
    const kan: string[] = []
    for (let s = 0; s < 3; s++)
      for (let a = 1; a <= 4; a++) if (kinds.has(s * 9 + a - 1) && kinds.has(s * 9 + a + 4)) kan.push(`${a}と${a + 5}${['萬', '筒', '索'][s]}→${a + 1}${a + 4}`)
    if (kan.length) {
      ids.add('MJ-11-012')
      lines.push(heur(`間四軒：${kan.join('、')}`))
    }
    if (!lines.length) return null
    const caution = [heur('裏スジ・またぎスジ・間四軒は、相手の形を推定する補助情報です。当たりと決まるものではありません。'), rule(`現物（${NAMES[seat]}の捨て牌）は確定情報なので、推測より優先します。`)]
    return mk(this, {
      title: `河の読み（${NAMES[seat]}）`,
      reason: heur(`${NAMES[seat]}の河から、待ちの形を推定する手がかりを挙げます。`),
      explain: lines,
      caution,
      highlights: [{ role: 'danger', where: 'river', tiles: [...(decl ? [decl.tile] : []), ...early.map((d) => d.tile)] }],
      dedupeKey: `def.read:${seat}:${ds.length}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 残りスジ（16-001〜003） ----------
const remainRule: CoachRule = {
  id: 'def.remain',
  category: '残りスジ',
  difficulty: 2,
  importance: 2,
  timings: ['otherRiichi', 'draw', 'manual'],
  condition: 'リーチ者に対して、まだ通っていない両面のスジ（残りスジ）の本数を数える',
  exceptions: '残りスジの数は放銃の確率ではない',
  cooldown: 4,
  catalogIds: ['MJ-16-001', 'MJ-16-002', 'MJ-16-003'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const seat = rs[0]
    const g = genbutsuKinds(v, seat)
    const remain: string[] = []
    let killedByWall = 0
    for (let s = 0; s < 3; s++)
      for (let a = 1; a <= 6; a++) {
        const lo = s * 9 + a - 1
        const hi = lo + 3
        if (g.has(lo) || g.has(hi)) continue
        // 両面の形（a+1, a+2）が壁で作れない
        if (v.visible[lo + 1] >= 4 || v.visible[lo + 2] >= 4) {
          killedByWall++
          continue
        }
        remain.push(`${a}${a + 3}${['萬', '筒', '索'][s]}`)
      }
    const ids = ['MJ-16-001', 'MJ-16-002']
    const lines: CoachLine[] = [
      rule('両面のスジは各色6本（14・25・36・47・58・69）、合計18本です。どちらかの端が現物のスジは、両面待ちとしては否定できます（例：4が現物なら14と47）。'),
      calc(`${NAMES[seat]}に対して残っているスジ：${remain.length}本${killedByWall ? `（ほかに壁で両面が作れないスジ${killedByWall}本を除外）` : ''}`),
      calc(remain.join('・')),
    ]
    const caution = [heur('残りスジが少ないほど、まだ通っていないスジは警戒が必要です。ただし、正確な放銃の確率ではありません。')]
    if (remain.length <= 6) ids.push('MJ-16-003')
    return mk(this, {
      title: `残りスジ ${remain.length}本`,
      reason: rule(`${NAMES[seat]}のリーチに対して、両面待ちの可能性が残っているスジを数えました。`),
      explain: lines,
      caution,
      dedupeKey: `def.remain:${seat}:${remain.length}`,
      catalogIds: ids,
    })
  },
}

// ---------- ベタオリ（15-013〜018） ----------
const betaoriRule: CoachRule = {
  id: 'def.betaori',
  category: 'ベタオリ',
  difficulty: 2,
  importance: 3,
  timings: ['draw', 'manual'],
  condition: '他家がリーチしていて自分が2シャンテン以上のとき（または2人以上が攻撃しているとき）、降りる場合の打牌の順番を示す',
  exceptions: '押すか降りるかの判断は第5段階（押し引き）で扱う。ここでは降りる場合の手順だけを示す',
  cooldown: 3,
  catalogIds: ['MJ-15-013', 'MJ-15-014', 'MJ-15-015', 'MJ-15-016', 'MJ-15-017', 'MJ-15-018'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi) return null
    const th = threats(v)
    if (!th.riichi.length) return null
    const c = countsOf(v.handKinds)
    const sh = shanten(c.slice(), v.myMeldCount)
    const many = th.riichi.length + th.melded.length >= 2
    if (sh < 2 && !many) return null
    const seats = [...th.riichi, ...th.melded]
    const kinds = handKinds(v)
    const score = (k: Kind) => Math.min(...seats.map((s) => safetyScore(v, k, s)))
    const order = kinds.map((k) => ({ k, sc: score(k), n: c[k] })).sort((a, b) => b.sc - a.sc)
    const genAll = kinds.filter((k) => th.riichi.every((s) => genbutsuKinds(v, s).has(k)))
    const safeCount = genAll.reduce((a, k) => a + c[k], 0)
    const ids = new Set(['MJ-15-014', 'MJ-15-017', 'MJ-15-018'])
    const lines: CoachLine[] = [heur(`降りる場合の順番（安全度の目安の高い順）：${order.slice(0, 6).map((o) => `${kindText(o.k)}${o.n > 1 ? `×${o.n}` : ''}`).join(' → ')}`)]
    lines.push(rule(`全リーチ者の現物：${genAll.length ? `${kindsText(genAll)}（${safeCount}枚＝${safeCount}巡しのげる）` : 'なし'}`))
    if (!genAll.length) {
      ids.add('MJ-15-016')
      lines.push(heur('現物がないので、字牌の見え方・スジ・壁・残り枚数から、相対的に危険の少ない牌を選びます。'))
    }
    const d = decompose(c.slice(), v.myMeldCount)[0]
    const strong = d ? d.blocks.filter((b) => b.type === 'shuntsu' || b.type === 'koutsu' || b.type === 'pair').flatMap((b) => b.kinds) : []
    const breakSafe = genAll.filter((k) => strong.includes(k) || v.doraKinds.includes(k))
    if (breakSafe.length) {
      ids.add('MJ-15-013')
      lines.push(heur(`${kindsText(breakSafe)} は面子・雀頭・ドラの一部ですが、安全なら崩して切る候補です。`))
    }
    if (many) {
      ids.add('MJ-15-015')
      lines.push(heur(`${seats.map((s) => NAMES[s]).join('・')}の${seats.length}人が攻撃しています。全員に通る共通の安全牌を探します。`))
    }
    const caution = [heur('ノーテン罰符（最大3000点）を避けるためだけに危険牌を押すことはしません。順位上テンパイが必要な場合は比べます。'), rule('ツモ和了での失点は避けられませんが、放銃は自分の打牌で避けられます。避けられる放銃を減らすのが降りの目的です。')]
    return mk(this, {
      title: '降りる場合の手順（ベタオリ）',
      reason: calc(`${th.riichi.map((s) => NAMES[s]).join('・')}がリーチ、自分は${sh}シャンテンです。`),
      explain: lines,
      caution,
      highlights: [{ role: 'safe', where: 'hand', kinds: genAll }],
      dedupeKey: `def.betaori:${seats.join(',')}:${order.slice(0, 3).map((o) => o.k).join(',')}`,
      catalogIds: [...ids],
    })
  },
}

// ---------- 選んだ牌の安全度（13-012） ----------
const selectRule: CoachRule = {
  id: 'def.select',
  category: '現物・安全牌',
  difficulty: 2,
  importance: 3,
  timings: ['select', 'discard'],
  condition: '他家のリーチ中に牌を選んだ（切った）とき、その牌の安全度を相手ごとに示す',
  exceptions: '押すべきかどうかは手の価値による（第5段階）。ここでは安全度の情報だけを示す',
  cooldown: 0,
  catalogIds: ['MJ-13-012'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi || ctx.tile === undefined) return null
    const rs = riichiSeats(v)
    if (!rs.length) return null
    const k = kindOf(ctx.tile)
    const lines: CoachLine[] = []
    let anyGen = false
    for (const seat of rs) {
      const g = genbutsuKinds(v, seat)
      if (g.has(k)) {
        lines.push(rule(`${NAMES[seat]}：現物（ロンされません）`))
        continue
      }
      if (isHonor(k)) lines.push(heur(`${NAMES[seat]}：字牌（ほかに${honorSeen(v, k) - v.handKinds.filter((x) => x === k).length}枚見え）`))
      else {
        const st = sujiState(k, g)
        const ch = sequenceChance(v, k)
        lines.push(heur(`${NAMES[seat]}：${st.state}${ch.noChance ? '・ノーチャンス' : ch.oneChance ? '・ワンチャンス' : ''}`))
      }
      if (v.handKinds.some((x) => g.has(x))) anyGen = true
    }
    const allGen = rs.every((s) => genbutsuKinds(v, s).has(k))
    if (allGen) return null
    return mk(this, {
      title: `${kindText(k)} の安全度`,
      importance: anyGen ? 3 : 2,
      reason: heur(`${ctx.timing === 'select' ? '選んだ' : '切った'} ${kindText(k)} は、リーチ者の現物ではありません。`),
      explain: lines,
      caution: [heur('現物・壁・スジ・字牌の見え方・ワンチャンス・無スジの順は固定ではなく、成立しうる待ちと相手ごとのリスクを比べます。'), ...(anyGen ? [rule('手牌に現物があります。降りるなら現物から切ります。')] : [])],
      highlights: [{ role: 'safe', where: 'hand', kinds: handKinds(v).filter((x) => rs.every((s) => genbutsuKinds(v, s).has(x))) }],
      dedupeKey: `def.select:${k}:${v.turn}`,
      catalogIds: ['MJ-13-012'],
    })
  },
}

export const DEFENSE_RULES: CoachRule[] = [genbutsuRule, sujiRule, kabeRule, honorRule, dangerRule, readRule, remainRule, betaoriRule, selectRule]
