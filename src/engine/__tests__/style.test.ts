// Phase 4：雀風パラメータが判断に表れるか（同じ局面で、雀風によって判断が変わる）
import { describe, expect, it } from 'vitest'
import { createGame, type GameState } from '../game'
import { DEFAULT_RULES } from '../rules'
import { PROFILES } from '../cpuProfiles'
import { callWorth, decidePushFold } from '../pushFold'
import { evaluateDiscards } from '../analysis'
import { threats } from '../safety'
import { parseKinds, type Kind, type Tile } from '../tiles'

function withProfile(s: GameState, id: string) {
  s.players[0].cpu = { profileId: id, level: 'strong', name: id, icon: '', color: '', pro: id !== 'standard' }
  return s
}

describe('雀風パラメータ', () => {
  it('標準＋30名。全モデルが22個のパラメータを持ち、表示名とIDが分かれている', () => {
    expect(PROFILES.filter((p) => p.pro)).toHaveLength(30)
    expect(new Set(PROFILES.map((p) => p.id)).size).toBe(31)
    expect(new Set(PROFILES.map((p) => p.anonName)).size).toBe(31)
    for (const p of PROFILES) {
      expect(Object.keys(p.params)).toHaveLength(22)
      expect(p.realName).not.toBe(p.id)
      expect(p.anonName.length).toBeGreaterThan(0)
    }
  })
  it('副露志向の低い門前高打点型は、同じ鳴きでも鳴かない（標準・精密分析型は鳴く）', () => {
    const info = { shBefore: 2, shAfter: 1, yakuOk: true, yakuhai: false, doraInCall: 0, closedValue: 2000 }
    const s = createGame(DEFAULT_RULES, 1)
    expect(callWorth(withProfile(s, 'standard'), 0, info)).toBe(true)
    expect(callWorth(withProfile(s, 'shibukawa'), 0, info)).toBe(true)
    expect(callWorth(withProfile(s, 'kurosawa'), 0, info)).toBe(false) // 以前のID でも黒沢咲モデル（副露 0.6）
    expect(callWorth(withProfile(s, 'kobayashi_go'), 0, info)).toBe(true)
  })
  it('押し率の高い雀風（牌譜から較正）ほど、リーチに対して押す価値を高く見る', () => {
    const s = createGame(DEFAULT_RULES, 3)
    const used = new Array(34).fill(0)
    const take = (k: Kind): Tile => k * 4 + used[k]++
    s.players.forEach((p) => { p.hand = []; p.discards = []; p.melds = []; p.riichi = false })
    s.players[0].hand = parseKinds('234m567p345s66m78p5s').map(take)
    s.players[0].drawn = s.players[0].hand[13]
    // リーチ者の河：字牌と 6萬（手牌の 66萬 が現物になる）
    for (const [i, k] of [27, 28, 29, 30, 31, 5].entries()) s.players[1].discards.push({ tile: take(k as Kind), tsumogiri: false, riichi: false, calledBy: null, seq: i })
    s.players[1].riichi = true
    s.players[1].riichiIndex = 5
    s.drawIndex = 80
    s.phase = { type: 'action', afterCall: false }
    s.turn = 0
    const pushScore = (id: string) => {
      withProfile(s, id)
      const d = decidePushFold(s, 0, evaluateDiscards(s, 0, true, 'auto', 1), threats(s, 0).filter((t) => t.reason === 'riichi'))
      const att = d.scores.slice().sort((a, b) => b.e.value - a.e.value)[0]
      const safe = d.scores.slice().sort((a, b) => a.dealIn - b.dealIn)[0]
      return att.total - safe.total
    }
    const hi = PROFILES.filter((p) => p.pro).sort((a, b) => b.params.riskTolerance - a.params.riskTolerance)[0]
    const lo = PROFILES.filter((p) => p.pro).sort((a, b) => a.params.riskTolerance - b.params.riskTolerance)[0]
    expect(pushScore(hi.id)).toBeGreaterThan(pushScore(lo.id))
  })
})
