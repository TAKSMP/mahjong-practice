// 【18 符計算・点数計算】【07-002 平和の符】【06-009 状況役】（和了時・流局時）
// 局の終わりに公開される和了者の手・役・符の内訳（エンジンの計算結果）を、一覧のルールに沿って解説する。
import { calcPayment } from '../../engine/yaku'
import type { CoachLine, CoachRule } from '../types'
import type { ViewWin } from '../view'
import { calc, mk, rule } from './common'

const NAMES = ['あなた', '下家', '対面', '上家']

/** 一覧 18-008〜010 の表 */
const TABLE: Record<number, { child: number[]; dealer: number[]; id: string }> = {
  30: { child: [1000, 2000, 3900, 7700], dealer: [1500, 2900, 5800, 11600], id: 'MJ-18-008' },
  40: { child: [1300, 2600, 5200, 8000], dealer: [2000, 3900, 7700, 12000], id: 'MJ-18-009' },
  25: { child: [0, 1600, 3200, 6400], dealer: [0, 2400, 4800, 9600], id: 'MJ-18-010' },
}

function winLines(w: ViewWin, honba: number, sticks: number, ids: Set<string>): CoachLine[] {
  const r = w.result
  const tsumo = w.from === null
  const lines: CoachLine[] = []
  const who = `${NAMES[w.winner]}の${tsumo ? 'ツモ' : `ロン（${NAMES[w.from!]}から）`}`
  lines.push(rule(`${who}：${r.yaku.map((y) => y.name).join('・')}${r.dora + r.aka + r.ura ? `・ドラ${r.dora + r.aka + r.ura}` : ''}`))
  if (r.yaku.some((y) => ['ippatsu', 'haitei', 'houtei', 'rinshan', 'chankan', 'doubleRiichi'].includes(y.id))) {
    ids.add('MJ-06-009')
    lines.push(rule(`和了の状況で決まる役：${r.yaku.filter((y) => ['ippatsu', 'haitei', 'houtei', 'rinshan', 'chankan', 'doubleRiichi'].includes(y.id)).map((y) => y.name).join('・')}`))
  }
  if (!r.yakuman) {
    // 符の内訳
    if (r.fuDetail.length) {
      lines.push(rule(`符の内訳：${r.fuDetail.map((f) => `${f.label} ${f.fu}符`).join('、')} → ${r.fu}符`))
      for (const f of r.fuDetail) {
        if (/副底|門前|ツモ|待ち/.test(f.label)) ids.add('MJ-18-001')
        if (/雀頭/.test(f.label)) ids.add('MJ-18-002')
        if (/刻/.test(f.label)) ids.add('MJ-18-003')
        if (/槓/.test(f.label)) ids.add('MJ-18-004')
        if (/平和/.test(f.label)) (ids.add('MJ-07-002'), ids.add('MJ-18-006'))
        if (/七対子/.test(f.label)) ids.add('MJ-18-006')
      }
      if (r.wait === 'shanpon' && !tsumo) {
        ids.add('MJ-18-005')
        lines.push(rule('シャンポン待ちをロンで完成させた刻子は、明刻（ポンと同じ）として数えます。'))
      }
      const raw = r.fuDetail.reduce((a, f) => a + f.fu, 0)
      if (raw !== r.fu && !r.fuDetail.some((f) => /平和|七対子/.test(f.label))) {
        ids.add('MJ-18-006')
        lines.push(rule(`符は10符単位に切り上げます（${raw}符 → ${r.fu}符）。`))
      }
    }
    // 基本点
    if (!r.limit) {
      ids.add('MJ-18-007')
      lines.push(rule(`基本点 = 符×2^(翻+2) = ${r.fu}×2^${r.han + 2} = ${r.fu * 2 ** (r.han + 2)}点。${tsumo ? (w.winnerIsDealer ? '親のツモは子が各2倍' : '子のツモは子が1倍・親が2倍') : w.winnerIsDealer ? '親のロンは6倍' : '子のロンは4倍'}（各支払いは100点単位に切り上げ）`))
      const t = TABLE[r.fu]
      if (t && r.han >= 1 && r.han <= 4 && !tsumo) {
        const exp = (w.winnerIsDealer ? t.dealer : t.child)[r.han - 1]
        const got = calcPayment(r.base, w.winnerIsDealer, false, 0).ron
        if (exp && exp === got) {
          ids.add(t.id)
          lines.push(rule(`${r.fu}符${r.han}翻の${w.winnerIsDealer ? '親' : '子'}のロンは${exp}点（早見表どおり）`))
        }
      }
    } else {
      ids.add('MJ-18-011')
      if (r.han >= 5 || r.fu * 2 ** (r.han + 2) >= 2000) ids.add('MJ-18-012')
      lines.push(rule(`${r.han}翻で${r.limit}。満貫以上は符に関係なく点数が決まります（5翻 満貫、6〜7翻 跳満、8〜10翻 倍満、11〜12翻 三倍満）。`))
      if (tsumo) ids.add('MJ-18-013')
    }
  } else {
    ids.add('MJ-18-011')
    lines.push(rule(`${r.limit}（役満は対局ルールの設定に従います）`))
  }
  const pay = calcPayment(r.base, w.winnerIsDealer, tsumo, honba)
  lines.push(calc(tsumo ? (w.winnerIsDealer ? `支払い：各${pay.tsumoChild}点` : `支払い：子${pay.tsumoChild}点・親${pay.tsumoDealer}点`) : `支払い：${pay.ron}点`))
  if (honba > 0 || sticks > 0) {
    ids.add('MJ-18-014')
    lines.push(rule(`本場${honba}：${tsumo ? `各${honba * 100}点` : `${honba * 300}点`}を加算。供託${sticks}本（${sticks * 1000}点）は和了者が受け取ります。`))
  }
  return lines
}

const winRule: CoachRule = {
  id: 'points.win',
  category: '点数計算・符計算',
  difficulty: 2,
  importance: 2,
  timings: ['win', 'manual'],
  condition: '誰かが和了したとき、役・符の内訳・基本点・支払いを示す（自分の和了を優先）',
  exceptions: 'なし（エンジンの計算結果を、そのまま一覧のルールで説明する）',
  cooldown: 0,
  catalogIds: ['MJ-18-001', 'MJ-18-002', 'MJ-18-003', 'MJ-18-004', 'MJ-18-005', 'MJ-18-006', 'MJ-18-007', 'MJ-18-008', 'MJ-18-009', 'MJ-18-010', 'MJ-18-011', 'MJ-18-012', 'MJ-18-013', 'MJ-18-014', 'MJ-07-002', 'MJ-06-009'],
  detect(ctx) {
    const v = ctx.view
    const res = v.result
    if (!res || res.type !== 'win' || res.wins.length === 0) return null
    const w = res.wins.find((x) => x.winner === 0) ?? res.wins[0]
    const ids = new Set<string>()
    // 供託は和了の時点で精算済みなので、点数移動から逆算する（1人の和了のとき）
    const tsumo = w.from === null
    const pay = calcPayment(w.result.base, w.winnerIsDealer, tsumo, v.honba)
    const gain = res.scoreDelta[w.winner]
    const extra = gain - pay.total
    const sticks = res.wins.length === 1 && extra > 0 && extra % 1000 === 0 ? extra / 1000 : 0
    const lines = winLines(w, v.honba, sticks, ids)
    if (res.wins.length === 1) lines.push(calc(gain === pay.total + sticks * 1000 ? `点数移動（+${gain}点）は、上の計算（支払い${pay.total}点${sticks ? `＋供託${sticks * 1000}点` : ''}）と一致しています。` : `点数移動は${gain}点です。`))
    return mk(this, {
      title: `和了の点数：${w.result.yakuman ? w.result.limit : `${w.result.han}翻${w.result.fu}符`}`,
      importance: w.winner === 0 || w.from === 0 ? 3 : 2,
      reason: rule(`${NAMES[w.winner]}が和了しました。点数の内訳を確認しましょう。`),
      explain: lines,
      dedupeKey: `points.win:${v.roundNo}:${w.winner}`,
      catalogIds: [...ids],
    })
  },
}

// MJ-18-015：流局時のノーテン罰符
const drawRule: CoachRule = {
  id: 'points.draw',
  category: '点数計算・符計算',
  difficulty: 1,
  importance: 2,
  timings: ['draw-game', 'manual'],
  condition: '荒牌流局（山がなくなって終わる）のとき',
  exceptions: '流し満貫・途中流局は別の扱い',
  cooldown: 0,
  catalogIds: ['MJ-18-015'],
  detect(ctx) {
    const res = ctx.view.result
    if (!res || res.type !== 'draw' || res.nagashi.length > 0) return null
    const n = res.tenpai.filter(Boolean).length
    const PAT: Record<number, string> = { 0: '全員ノーテン：点数の移動なし', 1: '1人テンパイ：テンパイ者が3000点を受け取る（ノーテン者が1000点ずつ）', 2: '2人テンパイ：テンパイ者が1500点ずつ受け取る', 3: '3人テンパイ：テンパイ者が1000点ずつ受け取る（ノーテン者が3000点払う）', 4: '全員テンパイ：点数の移動なし' }
    return mk(this, {
      title: '流局：ノーテン罰符',
      reason: rule(`流局です。テンパイ：${res.tenpai.map((t, i) => (t ? NAMES[i] : '')).filter(Boolean).join('・') || 'なし'}`),
      explain: [rule('ノーテン罰符は合計3000点で、テンパイ者とノーテン者で分けます。'), rule(PAT[n]), calc(`この局の移動：${res.scoreDelta.map((d, i) => `${NAMES[i]} ${d > 0 ? '+' : ''}${d}`).join('、')}`)],
      dedupeKey: `points.draw:${ctx.view.roundNo}`,
      catalogIds: ['MJ-18-015'],
    })
  },
}

export const POINT_RULES: CoachRule[] = [winRule, drawRule]
