import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ranking, roundLabel, type GameState, type WinRecord } from '../engine/game'
import { kindOf, sortTiles } from '../engine/tiles'
import { paymentLabel } from '../engine/yaku'
import { seatWindIndex } from '../engine/game'
import { TileView } from './Tile'
import { MeldView, isRedTile } from './Table'

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const DEAL_COUNTS = [0, 4, 8, 12, 13, 13, 14]
const DEAL_DURATIONS = [240, 300, 300, 300, 250, 360]
/** Only fresh rounds are presented; saved games with an actual draw/discard are not replayed. */
export function useDealFlow(s: GameState, landscape: boolean) {
  const fresh = s.phase.type === 'draw' && s.drawIndex === 52 && s.discardSeq === 0
  const [state, setState] = useState(() => ({ round: s.roundNo, step: fresh && !reduced() ? 0 : 6 }))
  const step = state.round === s.roundNo ? state.step : fresh && !reduced() ? 0 : 6
  const active = fresh && step < 6
  useEffect(() => {
    if (!active || !landscape) return
    const timer = window.setTimeout(() => setState({ round: s.roundNo, step: step + 1 }), DEAL_DURATIONS[step])
    return () => window.clearTimeout(timer)
  }, [active, landscape, s.roundNo, step])
  return { active, count: active ? DEAL_COUNTS[step] : 14, unsorted: active && step < 5 }
}

function WinHand({ win }: { win: WinRecord }) {
  const closed = sortTiles(win.hand.filter(t => t !== win.tile), new Set(win.hand.filter(isRedTile)))
  return <div className="fx-win-hand">
    {closed.map(t => <TileView key={t} kind={kindOf(t)} red={isRedTile(t)} />)}
    <span className="fx-tile-gap"/><TileView kind={kindOf(win.tile)} red={isRedTile(win.tile)} className="tile-win" />
    {win.melds.map((m,i) => <MeldView key={i} meld={m} seat={win.winner} small/>)}
  </div>
}
function yakuRows({ win }: { win: WinRecord }) {
  const r = win.result
  const rows = r.yaku.map(y => ({ name: y.name, value: y.yakuman ? (y.yakuman > 1 ? 'ダブル役満' : '役満') : `${y.han}翻` }))
  if (!r.yakuman) for (const [name, n] of [['ドラ', r.dora], ['赤ドラ', r.aka], ['裏ドラ', r.ura]] as const) if(n > 0) rows.push({ name, value: `${n}翻` })
  return rows
}
const scoreText = (n: number) => n > 0 ? `+${n}` : n < 0 ? `${n}` : '±0'
const seats = [[50,82],[80,43],[50,15],[20,43]]

function ScoreTransfer({ s, onNext, onDetails }: { s: GameState; onNext: () => void; onDetails: () => void }) {
  const res = s.roundResult!
  const [progress,setProgress] = useState(() => reduced() ? 1 : 0)
  const [ranksAfter,setRanksAfter] = useState(reduced)
  const skipRef = useRef(false)
  useEffect(() => {
    if (reduced()) return
    let id = 0; const start = performance.now()
    const tick = (now: number) => {
      if (skipRef.current) return
      const t = Math.min(1, Math.max(0, (now-start-450)/1250))
      setProgress(t*t*(3-2*t))
      if (now-start >= 2050) setRanksAfter(true)
      else id = requestAnimationFrame(tick)
    }
    id=requestAnimationFrame(tick); return () => cancelAnimationFrame(id)
  },[])
  const before = ranking(s,res.scoresBefore), after = ranking(s,res.scoresAfter)
  const skip = () => {skipRef.current=true;setProgress(1);setRanksAfter(true)}
  // Only draw transfer arrows for the actual payer/winner relationships recorded by the engine.
  const arrows = res.wins.flatMap(w => (w.from === null ? [0,1,2,3].filter(i=>i!==w.winner) : [w.from]).map(from=>({from,to:w.winner})))
  return <div className="fx-layer fx-score-transfer" role="dialog" aria-label="点数移動">
    <h2>{roundLabel(s)}　{res.type === 'win' ? '点数移動' : `${res.title}　点数移動`}</h2>
    <svg className="fx-score-arrows" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><marker id="fxArrow" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#c4f3ff"/></marker></defs>
      {arrows.map(({from,to},i)=>{const [x,y]=seats[from], [a,b]=seats[to];return <line key={i} x1={x+(a-x)*.22} y1={y+(b-y)*.22} x2={x+(a-x)*.78} y2={y+(b-y)*.78} stroke="#c4f3ff" strokeWidth=".65" markerEnd="url(#fxArrow)"/>})}
    </svg>
    {s.players.map((p,i)=>{const old=before.indexOf(i)+1, rank=(ranksAfter?after:before).indexOf(i)+1
      return <div key={i} className={`fx-seat-score fx-seat-score-${i} ${i===0?'fx-self':''}`}>
        <small>{p.name}</small><div><b key={rank} className={`fx-rank ${ranksAfter&&rank!==old?'fx-rank-change':''}`}>{rank}<small>位</small></b><strong>{progress===1?res.scoresAfter[i]:Math.round(res.scoresBefore[i]+(res.scoresAfter[i]-res.scoresBefore[i])*progress)}</strong></div>
        <span className={res.scoreDelta[i]>=0?'fx-positive':'fx-negative'}>{scoreText(res.scoreDelta[i])}</span>
      </div>})}
    <div className="fx-score-center">{ranksAfter?'順位確定':'点数移動中'}</div>
    <div className="fx-footer"><button onClick={onDetails}>詳細・振り返り</button><button className="fx-confirm" onClick={ranksAfter?onNext:skip}>{ranksAfter?(s.next?.over?'最終結果へ':'次の局へ'):'演出をスキップ'}</button></div>
  </div>
}

export function RoundFlow({s,onNext,details}: {s:GameState;onNext:()=>void;details:ReactNode}) {
  const res=s.roundResult!
  const [stage,setStage]=useState<'intro'|'win'|'scores'|'details'>(()=>res.wins.length&&!reduced()?'intro':res.wins.length?'win':'scores')
  const [index,setIndex]=useState(0)
  const win=res.wins[index]
  const rows=win?yakuRows({win}):[]
  const [revealed,setRevealed]=useState(0)
  const [showPoints,setShowPoints]=useState(reduced)
  useEffect(()=>{if(stage!=='intro')return;const t=window.setTimeout(()=>setStage('win'),1500);return()=>clearTimeout(t)},[stage])
  useEffect(()=>{
    if(stage!=='win'||!win)return
    if(reduced()){setRevealed(rows.length);setShowPoints(true);return}
    const timers=rows.map((_,i)=>window.setTimeout(()=>setRevealed(n=>Math.max(n,i+1)),450+i*360))
    timers.push(window.setTimeout(()=>setShowPoints(true),650+rows.length*360))
    return()=>timers.forEach(clearTimeout)
  },[stage,index,rows.length])
  if(stage==='details')return <>{details}</>
  if(stage==='scores')return <ScoreTransfer s={s} onNext={onNext} onDetails={()=>setStage('details')}/>
  if(stage==='intro'&&win)return <div className="fx-layer fx-win-intro" role="dialog" aria-label="和了演出" onClick={()=>setStage('win')}>
    <div className={`fx-win-call fx-win-call-${win.winner}`}>{win.from===null?'ツモ':'ロン'}<small>{s.players[win.winner].name}</small></div>
    <div className="fx-reveal-hand"><WinHand win={win}/></div><button className="fx-skip" onClick={()=>setStage('win')}>スキップ</button>
  </div>
  if(!win)return <ScoreTransfer s={s} onNext={onNext} onDetails={()=>setStage('details')}/>
  const r=win.result, isDealer=seatWindIndex(s,win.winner)===0
  const points=paymentLabel(r.base,isDealer,win.from===null)
  const next=()=>{if(!showPoints){setRevealed(rows.length);setShowPoints(true);return}if(index+1<res.wins.length){setRevealed(0);setShowPoints(reduced());setIndex(index+1)}else setStage('scores')}
  return <div className="fx-layer fx-result" role="dialog" aria-label="和了結果">
    <div className="fx-result-panel" key={index}>
      <header><b>{s.players[win.winner].name}</b><span>{win.from===null?'ツモ':'ロン'}{res.wins.length>1?` ${index+1}/${res.wins.length}`:''}</span></header>
      <WinHand win={win}/>
      <div className="fx-dora-row"><span>ドラ</span>{res.doraIndicators.map(t=><TileView key={t} kind={kindOf(t)} red={isRedTile(t)}/>)}{s.players[win.winner].riichi&&res.uraIndicators.length>0?<><span>裏ドラ</span>{res.uraIndicators.map(t=><TileView key={t} kind={kindOf(t)} red={isRedTile(t)}/>)}</>:null}</div>
      <div className="fx-yaku-list">{rows.slice(0,revealed).map((y,i)=><div className="fx-yaku" key={i}><span>{y.name}</span><b>{y.value}</b></div>)}</div>
      {showPoints?<div className="fx-points"><span>{r.yakuman?r.limit:`${r.han}翻 ${r.fu}符 ${r.limit??''}`}</span><strong>{points}</strong></div>:null}
    </div>
    <div className="fx-footer"><button onClick={()=>setStage('details')}>詳細・振り返り</button><button className="fx-confirm" onClick={next}>{!showPoints?'演出をスキップ':index+1<res.wins.length?'次の和了':'点数移動へ'}</button></div>
  </div>
}

export function FinalFlow({s,details,onAgain,onTitle,onReport}: {s:GameState;details:ReactNode;onAgain:()=>void;onTitle:()=>void;onReport?:()=>void}) {
  const [detail,setDetail]=useState(false)
  const [shown,setShown]=useState(()=>reduced()?4:0)
  const f=s.final!
  useEffect(()=>{if(reduced())return;const timers=f.order.map((_,i)=>window.setTimeout(()=>setShown(n=>Math.max(n,i+1)),320+i*520));return()=>timers.forEach(clearTimeout)},[])
  if(detail)return <>{details}</>
  return <div className="fx-layer fx-final" role="dialog" aria-label="終局結果">
    <h2>終局</h2><div className="fx-final-list">{f.order.slice(0,shown).map((seat,i)=><div className={`fx-final-row fx-final-${i} ${seat===0?'fx-self':''}`} key={seat}><b>{i+1}<small>位</small></b><span>{s.players[seat].name}</span><strong>{f.scores[seat]}</strong><em className={f.points[seat]>=0?'fx-positive':'fx-negative'}>{f.points[seat]>=0?'+':''}{f.points[seat].toFixed(1)}</em></div>)}</div>
    <div className="fx-footer">{shown<4?<button className="fx-confirm" onClick={()=>setShown(4)}>スキップ</button>:<><button onClick={()=>setDetail(true)}>詳細</button>{onReport?<button onClick={onReport}>分析レポート</button>:null}<button onClick={onTitle}>タイトルへ</button><button className="fx-confirm" onClick={onAgain}>もう一度遊ぶ</button></>}</div>
  </div>
}
