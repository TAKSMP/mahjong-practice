import { useState } from 'react'
import { CpuAvatar } from '../components/CpuAvatar'
import { profileById } from '../engine/cpuProfiles'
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
