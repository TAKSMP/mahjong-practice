// 和風ロビー。既存の Props と画面遷移を維持する。
import { useState, type CSSProperties, type PointerEvent } from 'react'
import type { Rules } from '../engine/rules'
import type { AppSettings, PlayStats } from '../settings'
import { TileView } from '../components/Tile'
import maiden from '../lobby-assets/maiden.webp'
import garden from '../lobby-assets/garden.webp'
import './lobby.css'
import { loadSetup, setupSummary } from '../cpuSetup'

interface Props {
  canResume: boolean
  stats: PlayStats
  rules: Rules
  settings: AppSettings
  onStart: () => void
  onResume: () => void
  onSettings: () => void
  onHelp: () => void
  onQuiz: () => void
  onReport: () => void
  reportCount: number
  coachMastered: number
  coachTotal: number
  coachMistakes: number
  onCoach: () => void
  quizMastered: number
  quizTotal: number
  onResetStats: () => void
}
const HINT_JP = { before: '打つ前のヒント', after: '打った直後の指摘', off: 'なし' }
// 桜の花びら：大きさ・速さ・揺れ・流れる向きをばらつかせる（決まった式なので描画のたびに同じ）
const PETALS = Array.from({ length: 26 }, (_, i) => {
  const r = (n: number) => ((i * 7919 + n * 104729) % 1000) / 1000
  return {
    '--x0': `${Math.round(r(1) * 112 - 6)}vw`,
    '--x1': `${Math.round(r(1) * 112 - 6 - 18 - r(2) * 22)}vw`,
    '--sz': `${(0.55 + r(3) * 0.9).toFixed(2)}`,
    '--dur': `${(9 + r(4) * 9).toFixed(1)}s`,
    '--delay': `${(-r(5) * 18).toFixed(1)}s`,
    '--sway': `${(10 + r(6) * 26).toFixed(0)}px`,
    '--swd': `${(2.2 + r(7) * 2.6).toFixed(1)}s`,
    '--hue': `${Math.round(r(8) * 3)}`,
  } as CSSProperties
})
const SPARKS = Array.from({ length: 9 }, (_, i) => ({
  left: `${6 + ((i * 53) % 38)}%`,
  top: `${10 + ((i * 37) % 70)}%`,
  animationDelay: `${-(i * 0.9).toFixed(1)}s`,
  animationDuration: `${2.6 + (i % 4) * 0.7}s`,
}))
/** 押した位置から広がる波紋（押下アニメーション） */
function ripple(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect()
  const d = document.createElement('span')
  d.className = 'lobby-ripple'
  d.style.left = `${x - r.left}px`
  d.style.top = `${y - r.top}px`
  el.appendChild(d)
  window.setTimeout(() => d.remove(), 650)
}

export function TitleScreen(p: Props) {
  const [confirmReset, setConfirmReset] = useState(false)
  const {stats, rules, settings} = p
  const v = stats.verdicts
  const totalV = v.best + v.good + v.soso + v.bad
  const pct = (n: number, d: number) => d ? `${Math.round(n/d*100)}%` : '—'
  const avg = stats.games ? (stats.ranks.reduce((a,n,i)=>a+n*(i+1),0)/stats.games).toFixed(2) : '—'
  return (
    <main className="lobby-page" aria-label="麻雀れんしゅう ホーム">
      <div className="lobby-bg" aria-hidden="true"><img src={garden} alt="" draggable={false} /></div>
      <div className="lobby-rays" aria-hidden="true" />
      <div className="lobby-char" aria-hidden="true">
        <img src={maiden} alt="" draggable={false} />
        <div className="lobby-sparks">{SPARKS.map((style, i) => <i key={i} style={style} />)}</div>
      </div>
      <div className="lobby-petals" aria-hidden="true">{PETALS.map((style, i) => <i key={i} style={style}><b /></i>)}</div>
      <header className="lobby-profile"><span className="lobby-crest" aria-hidden="true">✿</span><span><small>麻雀練習道場</small><b>ホーム</b></span></header>
      <section className="lobby-middle" aria-label="タイトルと成績">
        <div className="lobby-brand">
          <div className="lobby-tiles" aria-hidden="true">{([33,32,31] as const).map(k=><TileView key={k} kind={k}/>)}</div>
          <h1>麻雀れんしゅう</h1>
          <div className="lobby-ribbon" aria-hidden="true"><span/>❀<span/></div>
          <p>打ち筋サポートつき 4人打ち麻雀</p>
        </div>
        <div className="lobby-rules">
          <div>{rules.length === 'tonpuu' ? '東風戦' : '半荘戦'}・赤{rules.aka}枚・喰いタン{rules.kuitan ? 'あり' : 'なし'}</div>
          <div>サポート：{HINT_JP[settings.hintMode]}<br/>CPU：{setupSummary(loadSetup(settings.cpuLevel))}</div>
        </div>
        <section className="lobby-stats" aria-label="あなたの成績">
          <h2><span aria-hidden="true">✿</span> あなたの成績</h2>
          <div className="lobby-stat-grid">
            {[[stats.games,'対局'],[avg,'平均順位'],[pct(stats.wins,stats.rounds),'和了率'],[pct(stats.dealIns,stats.rounds),'放銃率']].map(([value,label])=><div key={label}><strong>{value}</strong><small>{label}</small></div>)}
          </div>
          <div className="lobby-verdict">{totalV ? <>打牌の評価：最善 {pct(v.best,totalV)}・良い {pct(v.good,totalV)}<br/>もう一歩 {pct(v.soso,totalV)}・要注意 {pct(v.bad,totalV)}</> : '打牌の評価：対局後に表示'}</div>
          {confirmReset ? <div className="lobby-reset"><span>成績を消しますか？</span><button type="button" onClick={()=>{p.onResetStats();setConfirmReset(false)}}>消す</button><button type="button" onClick={()=>setConfirmReset(false)}>やめる</button></div> : <button type="button" className="lobby-reset-link" disabled={!stats.games&&!stats.rounds&&!totalV} onClick={()=>setConfirmReset(true)}>↻ 成績をリセット</button>}
        </section>
      </section>
      <nav className="lobby-nav" aria-label="メインメニュー" onPointerDown={(e: PointerEvent<HTMLElement>) => { const b = (e.target as HTMLElement).closest<HTMLElement>('.lobby-button'); if (b) ripple(b, e.clientX, e.clientY) }}>
        {p.canResume && <button type="button" style={{ "--i": 0 } as CSSProperties} className="lobby-button lobby-gold" onClick={p.onResume}><span className="lobby-icon" aria-hidden="true">▶</span><span>続きから</span><span className="lobby-shine" aria-hidden="true" /></button>}
        <button type="button" style={{ "--i": 1 } as CSSProperties} className={`lobby-button ${p.canResume?'lobby-indigo':'lobby-gold'}`} onClick={p.onStart}><span className="lobby-icon" aria-hidden="true">◇</span><span>{p.canResume?'新しく対局する':'対局をはじめる'}</span><span className="lobby-shine" aria-hidden="true" /></button>
        <button type="button" style={{ "--i": 2 } as CSSProperties} className="lobby-button lobby-rose" onClick={p.onQuiz}><span className="lobby-icon" aria-hidden="true">✿</span><span>定石クイズ100選<small>覚えた {p.quizMastered} / {p.quizTotal}</small></span><span className="lobby-shine" aria-hidden="true" /></button>
        <button type="button" style={{ "--i": 3 } as CSSProperties} className="lobby-button lobby-blue" onClick={p.onReport}><span className="lobby-icon" aria-hidden="true">▥</span><span>AI分析レポート<small>{p.reportCount ? `対局レポート ${p.reportCount}件` : '対局後の打牌を評価'}</small></span><span className="lobby-shine" aria-hidden="true" /></button>
        <button type="button" style={{ "--i": 4 } as CSSProperties} className="lobby-button lobby-blue" onClick={p.onCoach} data-testid="open-coach"><span className="lobby-icon" aria-hidden="true">▤</span><span>学習記録（コーチ）<small>習得 {p.coachMastered} / {p.coachTotal}項目{p.coachMistakes ? `・復習 ${p.coachMistakes}件` : ''}</small></span><span className="lobby-shine" aria-hidden="true" /></button>
        <button type="button" style={{ "--i": 5 } as CSSProperties} className="lobby-button lobby-indigo" onClick={p.onSettings}><span className="lobby-icon" aria-hidden="true">⚙</span><span>ルール・サポート設定</span><span className="lobby-shine" aria-hidden="true" /></button>
        <button type="button" style={{ "--i": 6 } as CSSProperties} className="lobby-button lobby-indigo" onClick={p.onHelp}><span className="lobby-icon" aria-hidden="true">▣</span><span>遊び方・役・用語の解説</span><span className="lobby-shine" aria-hidden="true" /></button>
      </nav>
    </main>
  )
}
