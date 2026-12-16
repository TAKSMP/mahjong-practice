import { useEffect, useState, type CSSProperties } from 'react'
import type { CpuLevel } from '../engine/ai'
import { PROFILES, PROFILE_DISCLAIMER, RADAR_KEYS, TENDENCY_KEYS, profileById, profileLabel, radarValues, tendencyValues } from '../engine/cpuProfiles'
import type { Rules } from '../engine/rules'
import {
  CPU_SEATS,
  ICONS,
  SEAT_LABEL,
  applyPreset,
  applyTablePreset,
  loadFavorites,
  loadLastSetup,
  saveFavorites,
  TABLE_PRESETS,
  saveSetup,
  withLevel,
  withProfile,
  type CpuSeat,
  type CpuSetup,
  type Preset,
  type SeatAvatars,
  avatarName,
  drawSeatAvatars,
} from '../cpuSetup'
import garden from '../lobby-assets/garden.webp'
import { DEFAULT_AVATARS } from '../defaultAvatars'
import { CpuAvatar, HAS_PRO_IMAGES, proAvatarUrl, proCardUrl } from '../components/CpuAvatar'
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
  onStart: (setup: CpuSetup, avatars: SeatAvatars) => void
}

export function CpuSetupScreen({ initial, rules, onRules, onBack, onStart }: Props) {
  const [setup, setSetup] = useState<CpuSetup>(initial)
  const [picker, setPicker] = useState<CpuSeat | null>(null)
  const [iconFor, setIconFor] = useState<CpuSeat | null>(null)
  const [editName, setEditName] = useState<CpuSeat | null>(null)
  const [tables, setTables] = useState(false)
  // 標準AIの見た目：この画面を開いたときに抽選し、「キャラクター変更」で席ごとに選び直せる
  const [avatars, setAvatars] = useState<SeatAvatars>(() => drawSeatAvatars())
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
      </header>

      <nav className="cs-presets" aria-label="一括設定">
        <button type="button" className="cs-table-btn" onClick={() => { tap(); setTables(true) }}>
          対戦卓 ▾
        </button>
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
          const bars = prof.pro ? tendencyValues(prof) : radarValues(prof, conf.level)
          const keys = prof.pro ? TENDENCY_KEYS : RADAR_KEYS
          const avId = !prof.pro && !conf.icon ? avatars[seat] : undefined
          const seatImg = proAvatarUrl(prof.id, prof.pro && !conf.icon, avId)
          return (
            <section key={seat} className={`cs-card ${prof.pro ? 'is-pro' : ''}`} style={{ '--i': idx, '--cs-color': prof.avatar.color } as CSSProperties}>
              <div className="cs-seat">{SEAT_LABEL[seat]}</div>
              <div className="cs-who">
                <button type="button" className={`cs-ava ${seatImg ? 'has-img' : ''}`} onClick={() => { tap(); setIconFor(iconFor === seat ? null : seat) }} aria-label="アイコンを変える">
                  {seatImg ? (
                    <CpuAvatar className="cs-ava-img" profileId={prof.id} real={prof.pro} avatarId={avId} mark={prof.avatar.mark} color={prof.avatar.color} label={name} />
                  ) : (
                    conf.icon || prof.avatar.mark
                  )}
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
                  <div className="cs-style">{prof.pro ? prof.style : avId ? avatarName(avId) : prof.style}</div>
                </div>
              </div>
              {prof.pro ? (prof.tuned ? <div className="cs-tend-note"><b className="cs-tuned">★この端末で調整中</b></div> : null) : <p className="cs-desc">{prof.description}</p>}
              <div className={`cs-bars ${prof.pro ? 'is-tend' : ''}`} aria-label={prof.pro ? '雀風の傾向（牌譜より・30名平均が中央）' : 'CPUの能力値'}>
                {keys.map((k, i) => (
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
        <p className="cs-note">{anyPro ? PROFILE_DISCLAIMER : '「キャラクター変更」で、雀風の違うCPUを選べます。強さ・表示名・アイコンも席ごとに変えられます。'}</p>
        <button type="button" className="cs-start" onClick={() => { playSound('gameStart'); onStart(setup, avatars) }}>
          対局開始 ▶
        </button>
      </footer>

      {picker !== null ? (
        <CharacterPicker
          seat={picker}
          current={setup.seats[picker].profileId}
          realNames={setup.realNames}
          avatar={avatars[picker]}
          onPick={(id) => { tap(); updateSeat(picker, (s) => withProfile(s, id)); setPicker(null) }}
          onPickAI={(aid) => { tap(); updateSeat(picker, (s) => withProfile(s, 'standard')); setAvatars((cur) => ({ ...cur, [picker]: aid })); setPicker(null) }}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {tables ? (
        <div className="cs-picker" role="dialog" aria-label="対戦卓を選ぶ" onClick={() => setTables(false)}>
          <div className="cs-picker-box cs-tables" onClick={(e) => e.stopPropagation()}>
            <div className="cs-picker-head">
              対戦卓（左から 上家・対面・下家）
              <button type="button" onClick={() => setTables(false)} aria-label="閉じる">×</button>
            </div>
            <div className="cs-table-list">
              {TABLE_PRESETS.map((t, i) => (
                <button key={t.name} type="button" onClick={() => { tap(); setSetup((cur) => applyTablePreset(cur, i)); setTables(false) }}>
                  <b>{t.name}</b>
                  <small>{t.ids ? t.ids.map((id) => profileLabel(profileById(id), setup.realNames)).join('・') : t.note}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

const TAGS = ['副露多め', '門前', 'リーチ', 'ダマ', '押し', '慎重', '打点', '手組み', '変則', 'バランス']
const PER_PAGE = 9

/** キャラクター一覧（検索・雀風タグ・お気に入り・ページ送り・ランダム） */
function CharacterPicker({ seat, current, realNames, avatar, onPick, onPickAI, onClose }: { seat: CpuSeat; current: string; realNames: boolean; avatar: string; onPick: (id: string) => void; onPickAI: (avatarId: string) => void; onClose: () => void }) {
  // 1段目：AI かプロ雀士か。AI はイラストキャラ、プロ雀士は従来の一覧
  const [kind, setKind] = useState<'choose' | 'ai' | 'pro'>('choose')
  if (kind === 'choose') {
    return (
      <div className="cs-picker" role="dialog" aria-label="キャラクターの種類を選ぶ" onClick={onClose}>
        <div className="cs-picker-box" onClick={(e) => e.stopPropagation()}>
          <div className="cs-picker-head">
            <span>{SEAT_LABEL[seat]}のキャラクター</span>
            <button type="button" onClick={onClose} aria-label="閉じる">×</button>
          </div>
          <div className="cs-kind">
            <button type="button" onClick={() => setKind('ai')}><b>AI</b><small>イラストのキャラクター</small></button>
            <button type="button" onClick={() => setKind('pro')}><b>プロ雀士</b><small>Mリーグ選手モデル</small></button>
          </div>
        </div>
      </div>
    )
  }
  if (kind === 'ai') {
    return (
      <div className="cs-picker" role="dialog" aria-label="AIのキャラクターを選ぶ" onClick={onClose}>
        <div className="cs-picker-box cs-picker-wide" onClick={(e) => e.stopPropagation()}>
          <div className="cs-picker-head">
            <span>{SEAT_LABEL[seat]}のAI</span>
            <button type="button" className="cs-std" onClick={() => setKind('choose')}>‹ もどる</button>
            <button type="button" className="cs-std" onClick={() => onPickAI(DEFAULT_AVATARS[Math.floor(Math.random() * DEFAULT_AVATARS.length)].id)}>🎲 ランダム</button>
            <button type="button" onClick={onClose} aria-label="閉じる">×</button>
          </div>
          <div className="cs-grid cs-ai-grid">
            {DEFAULT_AVATARS.map((a) => (
              <button key={a.id} type="button" className={`cs-ai-item ${current === 'standard' && avatar === a.id ? 'on' : ''}`} onClick={() => onPickAI(a.id)}>
                {a.icon ? <img src={a.icon} alt={a.name} draggable={false} /> : null}
                <small>{a.name}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
  return <ProPicker seat={seat} current={current} realNames={realNames} onPick={onPick} onBack={() => setKind('choose')} onClose={onClose} />
}

function ProPicker({ seat, current, realNames, onPick, onBack, onClose }: { seat: CpuSeat; current: string; realNames: boolean; onPick: (id: string) => void; onBack: () => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [favOnly, setFavOnly] = useState(false)
  const [favs, setFavs] = useState<string[]>(loadFavorites)
  const [page, setPage] = useState(0)
  const pros = PROFILES.filter((p) => p.pro)
  const list = pros.filter((p) => {
    if (favOnly && !favs.includes(p.id)) return false
    if (tag && !p.tags.includes(tag)) return false
    const name = profileLabel(p, realNames) + p.style + (realNames ? p.realName : '')
    return !q.trim() || name.includes(q.trim())
  })
  // 実名表示＋画像入りの版では、名前入りのカード画像で選ぶ（1ページ 10 名）
  const cardMode = HAS_PRO_IMAGES
  const per = cardMode ? 10 : PER_PAGE
  const pages = Math.max(1, Math.ceil(list.length / per))
  const pg = Math.min(page, pages - 1)
  const shown = list.slice(pg * per, pg * per + per)
  const toggleFav = (id: string) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]
    setFavs(next)
    saveFavorites(next)
  }
  return (
    <div className="cs-picker" role="dialog" aria-label="キャラクターを選ぶ" onClick={onClose}>
      <div className="cs-picker-box cs-picker-wide" onClick={(e) => e.stopPropagation()}>
        <div className="cs-picker-head">
          <span>{SEAT_LABEL[seat]}のキャラクター</span>
          <input className="cs-search" type="search" placeholder="名前・雀風で検索" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} />
          <button type="button" className="cs-std" onClick={onBack}>‹ もどる</button>
          <button type="button" className="cs-std" onClick={() => onPick(list.length ? list[Math.floor(Math.random() * list.length)].id : pros[0].id)}>🎲 ランダム</button>
          <button type="button" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <div className="cs-tags" role="group" aria-label="雀風で絞り込み">
          <button type="button" className={!tag && !favOnly ? 'on' : ''} onClick={() => { setTag(null); setFavOnly(false); setPage(0) }}>すべて</button>
          <button type="button" className={favOnly ? 'on' : ''} onClick={() => { setFavOnly(!favOnly); setPage(0) }}>★ お気に入り</button>
          {TAGS.map((t) => (
            <button key={t} type="button" className={tag === t ? 'on' : ''} onClick={() => { setTag(tag === t ? null : t); setPage(0) }}>{t}</button>
          ))}
        </div>
        <div className={`cs-grid ${cardMode ? 'is-cards' : ''}`}>
          {cardMode
            ? shown.map((p) => (
                <div key={p.id} className={`cs-cardpick ${current === p.id ? 'on' : ''}`}>
                  <button type="button" className="cs-cardpick-main" onClick={() => onPick(p.id)} aria-label={`${profileLabel(p, realNames)}（${p.tags.join('・')}）`}>
                    <img src={proCardUrl(p.id, true)} alt={profileLabel(p, realNames)} loading="lazy" decoding="async" draggable={false} onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')} />
                    <small>{p.tags.slice(0, 2).join('・')}</small>
                  </button>
                  <button type="button" className={`cs-fav ${favs.includes(p.id) ? 'on' : ''}`} onClick={() => toggleFav(p.id)} aria-label="お気に入り" aria-pressed={favs.includes(p.id)}>
                    {favs.includes(p.id) ? '★' : '☆'}
                  </button>
                </div>
              ))
            : null}
          {!cardMode && shown.map((p) => (
            <div key={p.id} className={`cs-item ${current === p.id ? 'on' : ''}`}>
              <button type="button" className="cs-item-main" onClick={() => onPick(p.id)}>
                <span className="cs-ava sm" style={{ background: p.avatar.color }}>{p.avatar.mark}</span>
                <span className="cs-pick-text">
                  <b>{profileLabel(p, realNames)}</b>
                  <small>{p.tags.join('・')}</small>
                </span>
              </button>
              <button type="button" className={`cs-fav ${favs.includes(p.id) ? 'on' : ''}`} onClick={() => toggleFav(p.id)} aria-label="お気に入り" aria-pressed={favs.includes(p.id)}>
                {favs.includes(p.id) ? '★' : '☆'}
              </button>
            </div>
          ))}
          {shown.length === 0 ? <p className="cs-empty">該当するモデルがありません</p> : null}
        </div>
        <div className="cs-pager">
          <button type="button" disabled={pg === 0} onClick={() => setPage(pg - 1)}>‹ 前へ</button>
          <span>{pg + 1} / {pages}（{list.length}名）・強さは「つよい」固定</span>
          <button type="button" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>次へ ›</button>
        </div>
      </div>
    </div>
  )
}
