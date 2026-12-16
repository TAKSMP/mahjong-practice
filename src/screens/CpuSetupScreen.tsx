import { useEffect, useState, type CSSProperties } from 'react'
import type { CpuLevel } from '../engine/ai'
import { PROFILES, PROFILE_DISCLAIMER, RADAR_KEYS, profileById, profileLabel, radarValues } from '../engine/cpuProfiles'
import type { Rules } from '../engine/rules'
import {
  CPU_SEATS,
  ICONS,
  SEAT_LABEL,
  applyPreset,
  loadLastSetup,
  saveSetup,
  withLevel,
  withProfile,
  type CpuSeat,
  type CpuSetup,
  type Preset,
} from '../cpuSetup'
import garden from '../lobby-assets/garden.webp'
import { playSound } from '../sound'
import './cpu-setup.css'

const LEVELS: { v: CpuLevel; label: string }[] = [
  { v: 'weak', label: 'よわい' },
  { v: 'normal', label: 'ふつう' },
  { v: 'strong', label: 'つよい' },
]

const PRESETS: { v: Preset; label: string }[] = [
  { v: 'allWeak', label: '全員よわい' },
  { v: 'allNormal', label: '全員ふつう' },
  { v: 'allStrong', label: '全員つよい' },
  { v: 'proRandom', label: 'プロ雀士ランダム' },
  { v: 'allRandom', label: '全CPUランダム' },
  { v: 'last', label: '前回の設定' },
  { v: 'reset', label: '初期設定に戻す' },
]

interface Props {
  initial: CpuSetup
  rules: Rules
  onRules: (r: Rules) => void
  onBack: () => void
  onStart: (setup: CpuSetup) => void
}

export function CpuSetupScreen({ initial, rules, onRules, onBack, onStart }: Props) {
  const [setup, setSetup] = useState<CpuSetup>(initial)
  const [picker, setPicker] = useState<CpuSeat | null>(null)
  const [iconFor, setIconFor] = useState<CpuSeat | null>(null)
  const [editName, setEditName] = useState<CpuSeat | null>(null)
  const hasLast = !!loadLastSetup()

  useEffect(() => saveSetup(setup), [setup])

  const tap = () => playSound('tap')
  const updateSeat = (seat: CpuSeat, f: (s: CpuSetup['seats'][CpuSeat]) => CpuSetup['seats'][CpuSeat]) =>
    setSetup((cur) => ({ ...cur, seats: { ...cur.seats, [seat]: f(cur.seats[seat]) } }))

  const anyPro = CPU_SEATS.some((seat) => profileById(setup.seats[seat].profileId).pro)

  return (
    <div className="cs-root" style={{ '--cs-bg': `url(${garden})` } as CSSProperties}>
      <header className="cs-head">
        <button type="button" className="cs-back" onClick={() => { tap(); onBack() }}>‹ もどる</button>
        <h1 className="cs-title">CPU設定</h1>
        <div className="cs-rule" role="group" aria-label="対局の長さ">
          {(['tonpuu', 'hanchan'] as const).map((len) => (
            <button
              key={len}
              type="button"
              className={rules.length === len ? 'on' : ''}
              aria-pressed={rules.length === len}
              onClick={() => { tap(); onRules({ ...rules, length: len }) }}
            >
              {len === 'tonpuu' ? '東風戦' : '半荘戦'}
            </button>
          ))}
        </div>
        <label className="cs-real">
          <input type="checkbox" checked={setup.realNames} onChange={(e) => setSetup({ ...setup, realNames: e.target.checked })} />
          プロ雀士名で表示
        </label>
      </header>

      <nav className="cs-presets" aria-label="一括設定">
        {PRESETS.map((p) => (
          <button
            key={p.v}
            type="button"
            disabled={p.v === 'last' && !hasLast}
            onClick={() => { tap(); setSetup((cur) => applyPreset(cur, p.v)) }}
          >
            {p.label}
          </button>
        ))}
      </nav>

      <main className="cs-cards">
        {CPU_SEATS.map((seat, idx) => {
          const conf = setup.seats[seat]
          const prof = profileById(conf.profileId)
          const name = conf.customName.trim() || profileLabel(prof, setup.realNames)
          const bars = radarValues(prof, conf.level)
          return (
            <section key={seat} className={`cs-card ${prof.pro ? 'is-pro' : ''}`} style={{ '--i': idx, '--cs-color': prof.avatar.color } as CSSProperties}>
              <div className="cs-seat">{SEAT_LABEL[seat]}</div>
              <div className="cs-who">
                <button type="button" className="cs-ava" onClick={() => { tap(); setIconFor(iconFor === seat ? null : seat) }} aria-label="アイコンを変える">
                  {conf.icon || prof.avatar.mark}
                </button>
                <div className="cs-names">
                  {editName === seat ? (
                    <input
                      className="cs-name-input"
                      autoFocus
                      maxLength={12}
                      defaultValue={conf.customName}
                      placeholder={profileLabel(prof, setup.realNames)}
                      onBlur={(e) => { updateSeat(seat, (s) => ({ ...s, customName: e.target.value })); setEditName(null) }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                    />
                  ) : (
                    <button type="button" className="cs-name" onClick={() => setEditName(seat)} aria-label="表示名を変える">
                      {name}<span aria-hidden="true"> ✎</span>
                    </button>
                  )}
                  <div className="cs-style">{prof.style}</div>
                </div>
              </div>
              <p className="cs-desc">{prof.description}</p>
              <div className="cs-bars" aria-label="能力値">
                {RADAR_KEYS.map((k, i) => (
                  <div key={k.key} className="cs-bar">
                    <span>{k.label}</span>
                    <i><b style={{ width: `${Math.round(bars[i] * 100)}%` }} /></i>
                  </div>
                ))}
              </div>
              <div className={`cs-levels ${prof.pro ? 'locked' : ''}`} role="group" aria-label="CPUの強さ">
                {LEVELS.map((l) => (
                  <button
                    key={l.v}
                    type="button"
                    className={conf.level === l.v ? 'on' : ''}
                    disabled={prof.pro && l.v !== 'strong'}
                    aria-pressed={conf.level === l.v}
                    onClick={() => { tap(); updateSeat(seat, (s) => withLevel(s, l.v)) }}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              {prof.pro ? <div className="cs-lock">🔒 プロ雀士モデルは強さ固定</div> : null}
              <button type="button" className="cs-change" onClick={() => { tap(); setPicker(seat) }}>キャラクター変更</button>

              {iconFor === seat ? (
                <div className="cs-icons" role="listbox" aria-label="アイコン">
                  {ICONS.map((ic) => (
                    <button
                      key={ic || 'default'}
                      type="button"
                      className={conf.icon === ic ? 'on' : ''}
                      onClick={() => { tap(); updateSeat(seat, (s) => ({ ...s, icon: ic })); setIconFor(null) }}
                    >
                      {ic || prof.avatar.mark}
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          )
        })}
      </main>

      <footer className="cs-foot">
        <p className="cs-note">{anyPro || setup.realNames ? PROFILE_DISCLAIMER : '「キャラクター変更」で、雀風の違うCPUを選べます。強さ・表示名・アイコンも席ごとに変えられます。'}</p>
        <button type="button" className="cs-start" onClick={() => { playSound('gameStart'); onStart(setup) }}>
          対局開始 ▶
        </button>
      </footer>

      {picker !== null ? (
        <div className="cs-picker" role="dialog" aria-label="キャラクターを選ぶ" onClick={() => setPicker(null)}>
          <div className="cs-picker-box" onClick={(e) => e.stopPropagation()}>
            <div className="cs-picker-head">
              {SEAT_LABEL[picker]}のキャラクター
              <button type="button" onClick={() => setPicker(null)} aria-label="閉じる">×</button>
            </div>
            <div className="cs-picker-list">
              {PROFILES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={setup.seats[picker].profileId === p.id ? 'on' : ''}
                  onClick={() => { tap(); updateSeat(picker, (s) => withProfile(s, p.id)); setPicker(null) }}
                >
                  <span className="cs-ava sm" style={{ background: p.avatar.color }}>{p.avatar.mark}</span>
                  <span className="cs-pick-text">
                    <b>{profileLabel(p, setup.realNames)}</b>
                    <small>{p.style}{p.pro ? '（強さ：つよい固定）' : '（強さを選べる）'}</small>
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  tap()
                  const p = PROFILES[Math.floor(Math.random() * PROFILES.length)]
                  updateSeat(picker, (s) => withProfile(s, p.id))
                  setPicker(null)
                }}
              >
                <span className="cs-ava sm" style={{ background: '#666' }}>？</span>
                <span className="cs-pick-text">
                  <b>ランダム</b>
                  <small>キャラクターをランダムに選ぶ</small>
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
