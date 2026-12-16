import { useState } from 'react'
import { CpuAvatar } from '../components/CpuAvatar'
import { baseProfileById, loadStyleOverrides, PARAM_MAX, PARAM_MIN, profileById, PROFILES, saveStyleOverrides, type StyleOverrides } from '../engine/cpuProfiles'
import { suggestTuning, TUNE_KEYS } from '../stats/styleTuning'
import type { CpuStatsStore } from '../stats/cpuStats'
import { loadCpuStats, resetCpuStats, summarizeRec, type StatRec } from '../stats/cpuStats'

const LV = { weak: 'よわい', normal: 'ふつう', strong: 'つよい' } as const
const f1 = (v: number | null) => (v == null ? '—' : v.toFixed(1))
const fp = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)}%`)
const fi = (v: number | null) => (v == null ? '—' : Math.round(v).toLocaleString())

function label(key: string): { name: string; profileId: string; pro: boolean } {
  if (key.startsWith('standard:')) return { name: `標準AI（${LV[key.split(':')[1] as keyof typeof LV] ?? ''}）`, profileId: 'standard', pro: false }
  const p = profileById(key)
  return { name: p.realName, profileId: p.id, pro: p.pro }
}

/** 雀風の調整：プロ雀士モデルの係数を、この端末の対局だけで変える（戦績からの提案つき） */
function StyleTuning({ store }: { store: CpuStatsStore }) {
  const pros = PROFILES.filter((p) => p.pro)
    .map((p) => ({ p, games: store.models[p.id]?.games ?? 0 }))
    .sort((a, b) => b.games - a.games || a.p.realName.localeCompare(b.p.realName, 'ja'))
  const [id, setId] = useState(pros[0]?.p.id ?? '')
  const [ov, setOv] = useState<StyleOverrides>(loadStyleOverrides)
  const base = baseProfileById(id)
  const cur = { ...base.params, ...(ov[id] ?? {}) }
  const advice = suggestTuning(id, store)
  const set = (next: StyleOverrides) => {
    saveStyleOverrides(next)
    setOv(loadStyleOverrides())
  }
  const change = (key: string, v: number) => set({ ...ov, [id]: { ...(ov[id] ?? {}), [key]: v } })
  const tuned = !!ov[id] && Object.keys(ov[id]).length > 0
  const tunedCount = Object.keys(ov).length
  return (
    <section className="tune" data-testid="style-tuning">
      <h3>雀風の調整</h3>
      <p className="cs-hint">
        プロ雀士モデルの雀風の係数を、<b>この端末の対局だけ</b>で変えられます（1.00＝30名の平均、牌譜から較正した値に▼印）。標準AIは学習の基準なので変えません。{tunedCount ? `今、${tunedCount}モデルを調整しています。` : ''}
      </p>
      <div className="tune-pick">
        <CpuAvatar className="final-ava sm" profileId={id} real mark={base.avatar.mark} color={base.avatar.color} label={base.realName} />
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="調整するモデル" data-testid="tune-model">
          {pros.map(({ p, games }) => (
            <option key={p.id} value={p.id}>
              {p.realName}
              {games ? `（${games}対局）` : ''}
              {ov[p.id] ? ' ★調整中' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className={`tune-advice ${advice.items.length ? 'has' : ''}`} data-testid="tune-advice">
        <b>戦績からの提案</b>
        <div>{advice.note}</div>
        {advice.items.map((s) => (
          <div key={s.key} className="tune-sugg">
            {s.text}
          </div>
        ))}
        {advice.items.length ? (
          <button type="button" className="btn btn-main" onClick={() => set({ ...ov, [id]: { ...(ov[id] ?? {}), ...Object.fromEntries(advice.items.map((s) => [s.key, s.proposed])) } })} data-testid="tune-apply">
            提案を反映する
          </button>
        ) : null}
      </div>
      <div className="tune-sliders">
        {TUNE_KEYS.map(({ key, label, desc }) => {
          const v = cur[key]
          const b = base.params[key]
          const pos = (x: number) => `${((x - PARAM_MIN) / (PARAM_MAX - PARAM_MIN)) * 100}%`
          return (
            <label key={key} className="tune-row">
              <span className="tune-label">
                {label}
                <small>{desc}</small>
              </span>
              <span className="tune-slider">
                <span className="tune-mark" style={{ left: pos(b) }} title={`較正値 ${b.toFixed(2)}`}>▼</span>
                <input type="range" min={PARAM_MIN} max={PARAM_MAX} step={0.01} value={v} onChange={(e) => change(key, Number(e.target.value))} aria-label={label} data-key={key} />
              </span>
              <span className={`tune-val ${Math.abs(v - b) > 0.005 ? 'changed' : ''}`}>{v.toFixed(2)}</span>
            </label>
          )
        })}
      </div>
      <div className="tune-foot">
        <button type="button" disabled={!tuned} onClick={() => { const n = { ...ov }; delete n[id]; set(n) }} data-testid="tune-reset">
          このモデルを較正値に戻す
        </button>
        {tunedCount ? (
          <button type="button" onClick={() => set({})}>
            すべてのモデルを戻す
          </button>
        ) : null}
      </div>
      <p className="cs-hint">変更は次の打牌から反映されます。係数は「評価が近い候補のどちらを選ぶか」の傾向で、本人の能力値や確率ではありません。調整したモデルは、本人の牌譜の傾向から離れます。</p>
    </section>
  )
}

/** CPU戦績：このアプリでの対局から集計した、CPUモデルごとの成績（本人の成績ではない） */
export function CpuStatsTab() {
  const [store, setStore] = useState(loadCpuStats)
  const [confirm, setConfirm] = useState(false)
  const rows: { key: string; name: string; profileId: string; pro: boolean; r: StatRec }[] = Object.entries(store.models)
    .map(([key, r]) => ({ key, ...label(key), r }))
    .sort((a, b) => b.r.games - a.r.games)
  const all = [{ key: 'player', name: 'あなた', profileId: '', pro: false, r: store.player }, ...rows]
  return (
    <div className="cpu-stats">
      <p className="cs-hint">
        このアプリで打った対局から集計した、<b>CPUモデルの成績</b>です（プロ雀士本人の成績ではありません）。順位の割合は対局数、和了・放銃・副露・リーチ率は局数、平均打点は和了・放銃の回数が分母です。
      </p>
      {all.every((x) => x.r.games === 0 && x.r.rounds === 0) ? <p className="cs-hint">まだ記録がありません。対局を終えると、ここに貯まります。</p> : null}
      <div className="cpu-stats-table" role="table">
        <div className="row head" role="row">
          <span>モデル</span><span>対局</span><span>平均順位</span><span>1着</span><span>4着</span><span>和了</span><span>放銃</span><span>副露</span><span>リーチ</span><span>平均和了</span><span>平均放銃</span>
        </div>
        {all.map((x) => {
          const s = summarizeRec(x.r)
          return (
            <div key={x.key} className={`row ${x.key === 'player' ? 'me' : ''}`} role="row">
              <span className="nm">
                {x.key !== 'player' ? <CpuAvatar className="final-ava sm" profileId={x.profileId} real={x.pro} mark={profileById(x.profileId).avatar.mark} color={profileById(x.profileId).avatar.color} label={x.name} /> : null}
                {x.name}
                {s.unstable && x.r.games > 0 ? <small className="unstable" title="対局数が少ないため、数字はまだ安定していません">※少</small> : null}
              </span>
              <span>{x.r.games}</span><span>{f1(s.avgRank)}</span><span>{fp(x.r.games ? s.rankPct[0] : null)}</span><span>{fp(x.r.games ? s.rankPct[3] : null)}</span>
              <span>{fp(s.winPct)}</span><span>{fp(s.dealPct)}</span><span>{fp(s.openPct)}</span><span>{fp(s.riichiPct)}</span><span>{fi(s.avgWin)}</span><span>{fi(s.avgDeal)}</span>
            </div>
          )
        })}
      </div>
      <p className="cs-hint">※少：対局数が20未満で、数字がまだ安定していません。雀風の違いを見るには、同じモデルと何十回か対局してください。</p>
      <StyleTuning store={store} />
      <div className="cpu-stats-foot">
        {confirm ? (
          <>
            CPU戦績をすべて消しますか？
            <button type="button" onClick={() => { resetCpuStats(); setStore(loadCpuStats()); setConfirm(false) }}>消す</button>
            <button type="button" onClick={() => setConfirm(false)}>やめる</button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirm(true)}>CPU戦績をリセット</button>
        )}
      </div>
    </div>
  )
}
