// 標準CPUの見た目（ランダムなオリジナルキャラクター）
import { describe, expect, it } from 'vitest'
import { DEFAULT_AVATARS, drawAvatars } from '../defaultAvatars'
import { defaultSetup, drawSeatAvatars, normalizeSetup, toIdentity, withProfile } from '../cpuSetup'
import { createGame } from '../engine/game'
import { autoStep } from '../engine/controller'

describe('標準CPUの見た目', () => {
  it('JSONの10種が読み込まれ、画像も紐付いている', () => {
    expect(DEFAULT_AVATARS).toHaveLength(10)
    for (const a of DEFAULT_AVATARS) {
      expect(a.id).toMatch(/^cpu_\d+$/)
      expect(a.icon).toBeTruthy()
    }
  })
  it('3人とも標準CPUなら、重複しない3種（何度引いても）', () => {
    for (let i = 0; i < 200; i++) {
      const d = drawSeatAvatars()
      expect(new Set([d[1], d[2], d[3]]).size).toBe(3)
    }
    expect(drawAvatars(10).sort()).toEqual(DEFAULT_AVATARS.map((a) => a.id).sort())
  })
  it('強さ3段階のどれでも同じ仕様。プロ雀士の席には付かない', () => {
    const av = { 1: 'cpu_01', 2: 'cpu_02', 3: 'cpu_03' } as const
    for (const lv of ['weak', 'normal', 'strong'] as const) {
      const s = defaultSetup(lv)
      s.seats[2] = withProfile(s.seats[2], 'kobayashi_go')
      expect(toIdentity(s, 1, av)).toMatchObject({ profileId: 'standard', level: lv, avatarId: 'cpu_01' })
      expect(toIdentity(s, 2, av).avatarId).toBeUndefined()
      expect(toIdentity(s, 3, av).avatarId).toBe('cpu_03')
    }
  })
  it('見た目の抽選は、対局の乱数（配牌・山）や AI の判断を変えない', () => {
    const play = (withAvatars: boolean) => {
      const g = createGame(undefined, 77)
      if (withAvatars) {
        drawSeatAvatars() // 抽選しても対局の乱数系列は別
        g.players.forEach((p, i) => i && (p.cpu = { profileId: 'standard', level: 'normal', name: '標準AI', icon: '標', color: '#000', pro: false, avatarId: `cpu_0${i}` }))
      } else {
        g.players.forEach((p, i) => i && (p.cpu = { profileId: 'standard', level: 'normal', name: '標準AI', icon: '標', color: '#000', pro: false }))
      }
      const wall = g.wall.slice()
      for (let k = 0; k < 3000; k++) {
        const r = autoStep(g, 'normal', [])
        if (r === 'roundEnd' || r === 'gameEnd') break
      }
      return { wall, scores: g.players.map((p) => p.score), seq: g.discardSeq }
    }
    expect(play(true)).toEqual(play(false))
  })
  it('プロ雀士モデルは実名表記のみ（保存データの匿名設定も実名に読み替える）', () => {
    expect(normalizeSetup({ realNames: false }).realNames).toBe(true)
  })
})
