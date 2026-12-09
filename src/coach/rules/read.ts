// 【14-004〜018 捨て牌読み・手出しツモ切り】他家の河と副露から、手の方向を推定する。
// すべて経験則（推定）。確定情報ではないので、現物・壁などの確定情報より下に置く。
// 手出し・ツモ切りは、河の牌がツモ切りのとき暗く表示される（画面で確認できる情報）ことを前提にしている。
import { isDragon, isHonor, isTerminal, numOf, suitOf, type Kind } from '../../engine/tiles'
import { kindText, kindsText } from '../hand'
import { SEAT_NAME } from '../defense'
import type { CoachLine, CoachRule, Highlight } from '../types'
import type { CoachView, ViewDiscard, ViewPlayer } from '../view'
import { heur, mk, rule } from './common'

const SUIT = ['萬子', '筒子', '索子']
const isMid = (k: Kind) => k < 27 && !isTerminal(k)
const windOf = (v: CoachView, seat: number) => 27 + ((seat - v.dealerSeat + 4) % 4)
const isYakuhaiFor = (v: CoachView, seat: number, k: Kind) => isDragon(k) || k === 27 + v.roundWind || k === windOf(v, seat)

/** 鳴かれた牌も河の順番には含める（河の流れを読むため） */
const flow = (p: ViewPlayer): ViewDiscard[] => p.discards

interface Hit {
  ids: string[]
  lines: CoachLine[]
  highlights: Highlight[]
  key: string
  strong?: boolean
}

function readSeat(v: CoachView, seat: number, timing: string): Hit | null {
  const p = v.players[seat]
  const ds = flow(p)
  if (ds.length < 3 && !p.melds.length) return null
  const ids = new Set<string>()
  const lines: CoachLine[] = []
  const hi: Highlight[] = []
  const who = SEAT_NAME[seat]
  const keys: string[] = []

  // 14-004 染め手：数牌の2色が多く、残り1色がほとんど出ない
  const bySuit = [0, 0, 0]
  for (const d of ds) if (d.kind < 27) bySuit[suitOf(d.kind)]++
  const numeric = bySuit[0] + bySuit[1] + bySuit[2]
  if (numeric >= 6) {
    const rest = [0, 1, 2].sort((a, b) => bySuit[a] - bySuit[b])[0]
    const others = numeric - bySuit[rest]
    if (bySuit[rest] <= 1 && others >= 6 && bySuit[rest] * 5 <= others) {
      ids.add('MJ-14-004')
      keys.push('so' + rest)
      const meldSuit = p.melds.filter((m) => m.kinds[0] < 27 && suitOf(m.kinds[0]) === rest).length
      lines.push(heur(`${who}：${SUIT[(rest + 1) % 3]}・${SUIT[(rest + 2) % 3]}が多く捨てられ、${SUIT[rest]}はほとんど出ていません。${SUIT[rest]}（と字牌）の染め手の可能性があります${meldSuit ? `（${SUIT[rest]}の副露あり：可能性が上がります）` : ''}。`))
    }
  }

  // 14-005 / 006 / 007：序盤の捨て牌の傾向
  const first = ds.slice(0, 6)
  if (first.length >= 6) {
    const yao = first.filter((d) => isHonor(d.kind) || isTerminal(d.kind)).length
    if (yao >= 4) {
      ids.add('MJ-14-005')
      keys.push('tan')
      lines.push(heur(`${who}：序盤6枚のうち${yao}枚が1・9・字牌です。タンヤオ寄りの手の可能性がありますが、通常の手でも一般的な切り方で、根拠は弱いです。`))
    }
    if (first.every((d) => isMid(d.kind)) && !p.melds.length) {
      ids.add('MJ-14-006')
      keys.push('mid')
      lines.push(heur(`${who}：序盤6枚がすべて中張牌です。チャンタ系・国士無双・七対子などの手も候補に入ります。`))
    }
  }
  if (ds.length >= 9 && !p.melds.length) {
    const yao = ds.filter((d) => isHonor(d.kind) || isTerminal(d.kind)).length
    if (yao <= 1) {
      ids.add('MJ-14-007')
      keys.push('kok')
      lines.push(heur(`${who}：${ds.length}枚捨てて、1・9・字牌が${yao}枚しか出ていません。国士無双などの可能性も頭の片隅に置きます（実際は、単に中張牌が多かっただけのことも多いです）。`))
    }
  }

  // 手出し・ツモ切りを使う読み
  const tedashi = ds.map((d, i) => ({ d, i })).filter((x) => !x.d.tsumogiri)
  // 14-008 直前の手出し2枚の関係
  const recent = tedashi.slice(-4)
  for (let a = 0; a + 1 < recent.length; a++) {
    const x = recent[a].d
    const y = recent[a + 1].d
    if (recent[a + 1].i - recent[a].i > 3) continue
    if (x.kind >= 27 || y.kind >= 27 || x.called || y.called) continue
    if (suitOf(x.kind) !== suitOf(y.kind)) continue
    const diff = Math.abs(numOf(x.kind) - numOf(y.kind))
    if (diff === 0) {
      ids.add('MJ-14-008')
      lines.push(heur(`${who}：${kindText(x.kind)}を手出しで2枚切りました。対子を落としているなら、手が七対子や他の形に寄っている可能性があります。`))
    } else if (diff === 1) {
      ids.add('MJ-14-008')
      lines.push(heur(`${who}：${kindText(x.kind)}と${kindText(y.kind)}の隣り合う牌を手出ししています。両面ターツを落とした（他の形を固めた）可能性があります。`))
    } else if (diff === 2) {
      ids.add('MJ-14-008')
      lines.push(heur(`${who}：${kindText(x.kind)}と${kindText(y.kind)}（1枚飛ばし）を手出ししています。嵌張ターツを落とした可能性があります。`))
    } else continue
    hi.push({ role: 'danger', where: 'river', tiles: [x.tile, y.tile] })
    keys.push(`t${x.kind}-${y.kind}`)
    break
  }

  // 14-009 手の進行を示す手出し（ドラ・長く持った字牌・リーチ者の現物）
  const lastTe = tedashi[tedashi.length - 1]
  if (lastTe && ds.length - 1 - lastTe.i <= 1) {
    const d = lastTe.d
    const notes: string[] = []
    if (v.doraKinds.includes(d.kind)) notes.push('ドラの手出し')
    if (isHonor(d.kind) && lastTe.i >= 6) notes.push('長く持っていた字牌の手出し')
    if (isMid(d.kind) && lastTe.i >= 8) notes.push('終盤に近い中張牌の手出し')
    if (notes.length) {
      ids.add('MJ-14-009')
      keys.push('p' + d.kind)
      lines.push(heur(`${who}：${kindText(d.kind)}の手出し（${notes.join('・')}）。手が進んだ（形が整った）可能性があります。`))
      hi.push({ role: 'danger', where: 'river', tiles: [d.tile] })
    }
  }

  // 14-010 / 012 副露の数と傾向
  if (p.melds.length >= 2) {
    const lastD = ds[ds.length - 1]
    if (p.melds.length >= 3) {
      ids.add('MJ-14-010')
      keys.push('m3')
      lines.push(heur(`${who}：3副露しています。手牌は4枚で、テンパイの可能性が高い状態です。`))
    } else if (lastD && !lastD.tsumogiri && isMid(lastD.kind)) {
      ids.add('MJ-14-010')
      keys.push('m2')
      lines.push(heur(`${who}：2副露のあと、中張牌（${kindText(lastD.kind)}）を手出ししました。テンパイの可能性があります。`))
    }
  }
  if (p.melds.length >= 1) {
    const yakuhai = p.melds.filter((m) => m.type !== 'chi' && isYakuhaiFor(v, seat, m.kinds[0]))
    const dorasInMelds = p.melds.reduce((a, m) => a + m.kinds.filter((k) => v.doraKinds.includes(k)).length, 0)
    const allMid = p.melds.every((m) => m.kinds.every(isMid))
    const floor = yakuhai.length + dorasInMelds
    const lineParts: string[] = []
    if (yakuhai.length) lineParts.push(`${kindsText(yakuhai.map((m) => m.kinds[0]))}の役牌（それだけで${yakuhai.length}翻）`)
    if (dorasInMelds) lineParts.push(`副露の中にドラ${dorasInMelds}枚`)
    if (v.rules.kuitan && allMid && !yakuhai.length) lineParts.push('タンヤオの可能性（喰いタンあり）')
    if (lineParts.length) {
      ids.add('MJ-14-011')
      keys.push('v' + floor)
      lines.push(heur(`${who}の見えている打点：${lineParts.join('、')}。見えている分の下限は${floor}翻で、実際の打点はそれ以上のことがあります（手牌のドラ・赤は見えません）。`))
    }
    const toitoi = p.melds.length >= 2 && p.melds.every((m) => m.type !== 'chi')
    const suits = new Set(p.melds.filter((m) => m.kinds[0] < 27).map((m) => suitOf(m.kinds[0])))
    const honors = p.melds.some((m) => m.kinds[0] >= 27)
    if (toitoi) {
      ids.add('MJ-14-012')
      keys.push('toi')
      lines.push(heur(`${who}：2副露とも刻子・槓子です。対々和の可能性があるので、場に出ていない（生牌の）字牌・数牌を警戒します。`))
    } else if (p.melds.length >= 2 && suits.size === 1) {
      ids.add('MJ-14-012')
      keys.push('fl' + [...suits][0])
      const s = [...suits][0]
      lines.push(heur(`${who}：${SUIT[s]}だけで副露しています${honors ? '（字牌あり）' : ''}。${SUIT[s]}と字牌の染め手を警戒します。`))
    }
  }

  // 14-013〜017 手出し・ツモ切り
  let tail = 0
  for (let i = ds.length - 1; i >= 0 && ds[i].tsumogiri && !ds[i].called; i--) tail++
  if (!p.riichi && ds.length >= 6 && tail >= 3) {
    ids.add('MJ-14-014')
    ids.add('MJ-14-013')
    keys.push('tg' + tail)
    lines.push(heur(`${who}：ツモ切りが${tail}回続いています。テンパイしているか、手が固まって受け入れが狭い可能性があります${p.melds.length ? '（副露後のツモ切りの継続はテンパイの可能性があります）' : ''}。`))
    if (p.melds.length) ids.add('MJ-14-017')
    hi.push({ role: 'danger', where: 'river', tiles: ds.slice(-tail).map((d) => d.tile) })
  }
  if (!p.riichi && ds.length >= 6) {
    let k = ds.length - 2
    let gap = 0
    while (k >= 0 && ds[k].tsumogiri && !ds[k].called) (gap++, k--)
    const last = ds[ds.length - 1]
    if (gap >= 2 && !last.tsumogiri && !last.called) {
      ids.add('MJ-14-015')
      keys.push('tt')
      lines.push(heur(`${who}：ツモ切りが${gap}回続いたあと、${kindText(last.kind)}を手出ししました。手の形が変わった可能性があります。`))
      hi.push({ role: 'danger', where: 'river', tiles: [last.tile] })
    }
  }
  const decl = ds.find((d) => d.riichi)
  if (decl && (timing === 'otherRiichi' || timing === 'manual')) {
    ids.add('MJ-14-016')
    keys.push('rd' + decl.tsumogiri)
    lines.push(heur(decl.tsumogiri ? `${who}：リーチ宣言牌（${kindText(decl.kind)}）はツモ切りです。以前からテンパイしていた可能性があります。` : `${who}：リーチ宣言牌（${kindText(decl.kind)}）は手出しです。手牌の構成が変わってのリーチです。宣言牌のあとに切る牌の周辺（スジ・ひっかけ）も確認します。`))
    hi.push({ role: 'danger', where: 'river', tiles: [decl.tile] })
  }
  if (timing === 'otherCall' && p.melds.length) {
    ids.add('MJ-14-017')
    keys.push('oc' + p.melds.length)
    lines.push(heur(`${who}：副露の直後の打牌は、鳴く前から持っていた牌です。このあとのツモ切りが続くようなら、テンパイの可能性があります。`))
  }
  if (!lines.length) return null
  if ([...ids].some((i) => ['MJ-14-008', 'MJ-14-009', 'MJ-14-013', 'MJ-14-014', 'MJ-14-015', 'MJ-14-016', 'MJ-14-017'].includes(i))) {
    ids.add('MJ-14-018')
    ids.add('MJ-14-013')
  }
  return { ids: [...ids], lines, highlights: hi, key: `${seat}:${keys.join(',')}`, strong: p.melds.length >= 3 || p.riichi }
}

const readRule: CoachRule = {
  id: 'read.river',
  category: '捨て牌読み',
  difficulty: 3,
  importance: 2,
  timings: ['otherRiichi', 'otherCall', 'manual'],
  condition: '他家の河・副露・手出し／ツモ切りから、染め手・タンヤオ・テンパイ気配などの可能性を示す',
  exceptions: '推定であり確定ではない。手出し・ツモ切りの表示がない環境では使わない。現物・壁などの確定情報を優先する',
  cooldown: 5,
  catalogIds: ['MJ-14-004', 'MJ-14-005', 'MJ-14-006', 'MJ-14-007', 'MJ-14-008', 'MJ-14-009', 'MJ-14-010', 'MJ-14-011', 'MJ-14-012', 'MJ-14-013', 'MJ-14-014', 'MJ-14-015', 'MJ-14-016', 'MJ-14-017', 'MJ-14-018'],
  detect(ctx) {
    const v = ctx.view
    if (v.myRiichi && ctx.timing !== 'manual') return null
    const hits: { seat: number; hit: Hit }[] = []
    for (let seat = 1; seat < 4; seat++) {
      const h = readSeat(v, seat, ctx.timing)
      if (h) hits.push({ seat, hit: h })
    }
    if (!hits.length) return null
    // イベントの当事者を優先する（リーチ・副露した相手）
    hits.sort((a, b) => Number(!!b.hit.strong) - Number(!!a.hit.strong))
    const use = hits.slice(0, 2)
    const ids = new Set<string>()
    use.forEach((h) => h.hit.ids.forEach((i) => ids.add(i)))
    const lines = use.flatMap((h) => h.hit.lines)
    const highlights = use.flatMap((h) => h.hit.highlights)
    return mk(this, {
      title: `河の読み（${use.map((h) => SEAT_NAME[h.seat]).join('・')}）`,
      reason: heur('河の流れ・副露・手出し／ツモ切りから、相手の手の方向を推定しました。'),
      explain: lines,
      caution: [
        heur('これらは推定です。当たり牌を決めるものではなく、警戒の度合いを調整するための材料です。'),
        rule('河のツモ切りは、牌が暗く表示されます。手出し・ツモ切りの情報は、その表示で確認できる範囲で使っています。'),
      ],
      highlights,
      dedupeKey: `read:${use.map((h) => h.hit.key).join('|')}`,
      catalogIds: [...ids],
    })
  },
}
export const READ_RULES: CoachRule[] = [readRule]
