// 【17 ドラ対応】
import { doraFromIndicator, isHonor, kindOf, numOf } from '../../engine/tiles'
import { kindText } from '../hand'
import type { CoachRule } from '../types'
import { calc, heur, mk, rule } from './common'

const idFor = (ind: number) => (isHonor(ind) ? 'MJ-17-010' : `MJ-17-00${numOf(ind)}`)

const doraRule: CoachRule = {
  id: 'dora.indicator',
  category: 'ドラの活用',
  difficulty: 1,
  importance: 2,
  timings: ['deal', 'doraUp', 'manual'],
  condition: '局の始め（ドラ表示）と、カンでドラが増えたとき',
  exceptions: 'なし',
  cooldown: 0,
  catalogIds: ['MJ-17-001', 'MJ-17-002', 'MJ-17-003', 'MJ-17-004', 'MJ-17-005', 'MJ-17-006', 'MJ-17-007', 'MJ-17-008', 'MJ-17-009', 'MJ-17-010', 'MJ-17-011', 'MJ-17-012'],
  detect(ctx) {
    const v = ctx.view
    const inds = ctx.timing === 'doraUp' ? v.doraIndicators.slice(-1) : v.doraIndicators
    if (inds.length === 0) return null
    const ids = inds.map(idFor)
    ids.push('MJ-17-012')
    const explain = inds.map((ind) => rule(`表示牌 ${kindText(ind)} → ドラは ${kindText(doraFromIndicator(ind))}${isHonor(ind) ? '（東→南→西→北→東、白→發→中→白の順）' : numOf(ind) === 9 ? '（9の次は同じ色の1）' : '（同じ色の次の数字）'}`))
    explain.push(rule('表示牌そのものはドラではありません。表示牌も「見えている牌」として残り枚数から除きます。'))
    const doraKinds = v.doraKinds
    const inHand = v.handKinds.filter((k) => doraKinds.includes(k))
    const redDora = v.hand.filter((t) => v.redTiles.includes(t) && doraKinds.includes(kindOf(t)))
    const dup = doraKinds.filter((k, i) => doraKinds.indexOf(k) !== i)
    if (redDora.length || dup.length) {
      ids.push('MJ-17-011')
      if (redDora.length) explain.push(rule(`赤の${kindText(kindOf(redDora[0]))}は、赤ドラ1翻＋通常のドラ1翻で、1枚で2翻です。`))
      if (dup.length) explain.push(rule(`表示牌が同じドラ（${kindText(dup[0])}）を2回指しているので、そのドラは1枚で2翻です。`))
    }
    const numbers = [calc(`手牌のドラ：${inHand.length}枚${redDora.length ? `（赤ドラと重なる牌${redDora.length}枚）` : ''}`)]
    return mk(this, {
      title: ctx.timing === 'doraUp' ? '新しいドラ' : 'ドラの確認',
      reason: rule(ctx.timing === 'doraUp' ? 'カンでドラ表示牌が1枚めくられました。' : 'この局のドラを確認しましょう。'),
      explain,
      numbers,
      caution: [heur('ドラは1枚1翻ですが、ドラだけでは和了れません（役が1つ必要）。')],
      highlights: [{ role: 'dora', where: 'hand', kinds: doraKinds }],
      dedupeKey: `dora:${v.roundNo}:${v.doraIndicators.join(',')}`,
      catalogIds: [...new Set(ids)],
    })
  },
}

export const DORA_RULES: CoachRule[] = [doraRule]
