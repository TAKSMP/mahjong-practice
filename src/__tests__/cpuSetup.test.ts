import { describe, expect, it } from 'vitest'
import { applyPreset, defaultSetup, normalizeSetup, toIdentity, withLevel, withProfile } from '../cpuSetup'
import { PROFILES } from '../engine/cpuProfiles'
import { createGame } from '../engine/game'
import { autoStep } from '../engine/controller'

describe('CPU設定', () => {
  it('プロ雀士モデルは強さが「つよい」に固定され、標準AIに戻すと3段階を選べる', () => {
    let s = withProfile(defaultSetup('weak').seats[1], 'okada')
    expect(s.level).toBe('strong')
    expect(withLevel(s, 'weak').level).toBe('strong')
    s = withProfile(s, 'standard')
    expect(withLevel(s, 'weak').level).toBe('weak')
  })
  it('全員よわい・ふつうは標準AIにしてから適用し、プロ雀士に弱い強さは付かない', () => {
    let cur = applyPreset(defaultSetup(), 'proRandom', () => 0.5)
    for (const seat of [1, 2, 3] as const) expect(PROFILES.find((p) => p.id === cur.seats[seat].profileId)!.pro).toBe(true)
    cur = applyPreset(cur, 'allWeak')
    for (const seat of [1, 2, 3] as const) expect(cur.seats[seat]).toMatchObject({ profileId: 'standard', level: 'weak' })
    const r = applyPreset(defaultSetup(), 'allRandom', () => 0.99)
    for (const seat of [1, 2, 3] as const) {
      const pro = PROFILES.find((p) => p.id === r.seats[seat].profileId)!.pro
      if (pro) expect(r.seats[seat].level).toBe('strong')
    }
  })
  it('壊れた保存データでも既定値で動く（版・不正な値）', () => {
    expect(normalizeSetup(null).seats[2].profileId).toBe('standard')
    const n = normalizeSetup({ seats: { 1: { profileId: 'nobody', level: 'god', icon: '💣' }, 2: { profileId: 'sasaki', level: 'weak' } } })
    expect(n.seats[1]).toMatchObject({ profileId: 'standard', level: 'normal', icon: '' })
    expect(n.seats[2]).toMatchObject({ profileId: 'sasaki_hisato', level: 'strong' }) // 以前のID（sasaki）を今のIDに読み替え
  })
  it('表示名はIDと分離：匿名表記と実名表記で名前だけが変わる', () => {
    const s = defaultSetup()
    s.seats[3] = withProfile(s.seats[3], 'kurosawa')
    expect(toIdentity(s, 3)).toMatchObject({ profileId: 'kurosawa_saki', name: '黒沢咲モデル', level: 'strong' }) // 実名表記のみ
    expect(toIdentity({ ...s, realNames: false }, 3).name).toBe('門前高打点型')
    s.seats[3].customName = 'サキ'
    expect(toIdentity(s, 3).name).toBe('サキ')
  })
  it('席ごとの強さで対局が最後まで進む', () => {
    const g = createGame(undefined, 42)
    const setup = defaultSetup()
    setup.seats[1].level = 'weak'
    setup.seats[2] = withProfile(setup.seats[2], 'shibukawa')
    for (const seat of [1, 2, 3] as const) g.players[seat].cpu = toIdentity(setup, seat)
    let steps = 0
    for (; steps < 5000; steps++) {
      const r = autoStep(g, 'normal', [])
      if (r === 'roundEnd' || r === 'gameEnd') break
    }
    expect(['roundEnd', 'gameEnd']).toContain(g.phase.type)
  })
})
