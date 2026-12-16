// 高度な期待値計算（1シャンテンの打点）
import { describe, expect, it } from 'vitest'
import { createGame } from '../game'
import { DEFAULT_RULES } from '../rules'
import { parseKinds, type Kind, type Tile } from '../tiles'
import { evaluateDiscards } from '../analysis'
import { oneShantenValue } from '../expectedValue'
import { roughPoints } from '../pushFold'

function setup(hand: string) {
  const s = createGame(DEFAULT_RULES, 5)
  const used = new Array(34).fill(0)
  const take = (k: Kind): Tile => {
    let t = k * 4 + used[k]++
    while (s.redTiles.includes(t)) t = k * 4 + used[k]++
    return t
  }
  s.players.forEach((p) => { p.hand = []; p.discards = []; p.melds = []; p.riichi = false })
  s.players[0].hand = parseKinds(hand).map(take)
  s.players[0].drawn = s.players[0].hand[13]
  s.drawIndex = 60
  s.phase = { type: 'action', afterCall: false }
  s.turn = 0
  return s
}

describe('1シャンテンの打点', () => {
  it('有効牌ごとのテンパイ形から打点を計算する（リーチの方が高い・役のあるテンパイの割合）', () => {
    const s = setup('234m567p34s66m78p9s1z')
    const e = evaluateDiscards(s, 0, false, 'auto', 1).find((x) => x.kind === 27)!
    expect(e.shanten).toBe(1)
    const r = oneShantenValue(s, 0, e, true)!
    const d = oneShantenValue(s, 0, e, false)!
    expect(r.points).toBeGreaterThan(0)
    expect(r.yakuRate).toBe(1)
    expect(r.points).toBeGreaterThanOrEqual(d.points)
    expect(d.yakuRate).toBeGreaterThan(0)
    expect(d.yakuRate).toBeLessThanOrEqual(1)
    expect(r.waits).toBeGreaterThan(0)
    // 同じ候補は2回目以降キャッシュから返す
    expect(oneShantenValue(s, 0, e, true)).toBe(r)
  })
  it('1シャンテン以外は計算しない', () => {
    const s = setup('234m567p34s66m78p9s1z')
    const far = evaluateDiscards(s, 0, false, 'auto', 1).find((x) => x.shanten !== 1)
    if (far) expect(oneShantenValue(s, 0, far, true)).toBeNull()
    expect(roughPoints(s, 0, evaluateDiscards(s, 0, false, 'auto', 1)[0])).toBeGreaterThan(0)
  })
})

import { condTags, styleOf } from '../pushFold'
import { condSummary, profileById } from '../cpuProfiles'
describe('牌譜の条件別の補正', () => {
  it('親・子、巡目、順位で鳴きの係数が変わる（標準AIは変わらない）', () => {
    const s = createGame(DEFAULT_RULES, 9)
    const id = 'kurosawa_saki'
    const cond = profileById(id).cond!
    expect(cond.call).toBeTruthy()
    s.players[1].cpu = { profileId: id, level: 'strong', name: 'x', icon: '', color: '', pro: true }
    s.players[2].cpu = { profileId: 'standard', level: 'strong', name: 'y', icon: '', color: '', pro: false }
    s.dealer = 1
    const tags = condTags(s, 1)
    expect(tags).toContain('dealer')
    const want = tags.reduce((x, tg) => x * (cond.call![tg] ?? 1), 1)
    expect(styleOf(s, 1).openCall).toBeCloseTo(profileById(id).params.openCall * want, 6)
    expect(styleOf(s, 2)).toBe(profileById('standard').params)
    expect(condSummary(profileById(id)).length).toBeGreaterThan(0)
  })
})
