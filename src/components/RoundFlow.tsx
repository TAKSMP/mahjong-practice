import { CpuAvatar } from './CpuAvatar'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ranking, roundLabel, seatWindIndex, displayName, type GameState, type WinRecord } from '../engine/game'
import { kindOf, sortTiles } from '../engine/tiles'
import { paymentLabel } from '../engine/yaku'
import { playSound } from '../sound'
import { TileView } from './Tile'
import { MeldView, isRedTile } from './Table'

// 演出の間合いは参考動画（雀魂の対局画面）のフレームから測った値。
// 「速さ」の設定（速い／遅い）で全体を伸び縮みさせる。

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** 演出全体の速さの倍率（.game の data-motion-speed を読む） */
function motionScale(): number {
  if (typeof document === 'undefined') return 1
  const v = document.querySelector<HTMLElement>('.game')?.dataset.motionSpeed
  return v === 'fast' ? 0.7 : v === 'slow' ? 1.25 : 1
}

/** 一定時間ごとに段階を進める（スキップすると最後の段階へ） */
function useTimeline(times: number[], active = true) {
  const [step, setStep] = useState(() => (reduced() ? times.length : 0))
  useEffect(() => {
    if (!active || reduced()) return
    const k = motionScale()
    const ids = times.map((t, i) => window.setTimeout(() => setStep((n) => Math.max(n, i + 1)), t * k))
    return () => ids.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
  return [step, () => setStep(times.length)] as const
}

// ---------- 配牌・理牌 ----------
// 動画：0.3秒ごとに4枚ずつ配られ（4→8→12→13枚）、約1.5秒で理牌、約1.9秒で第1ツモへ
const DEAL_COUNTS = [0, 4, 8, 12, 13, 13, 14]
const DEAL_DURATIONS = [240, 300, 300, 300, 250, 360]
/** 新しい局だけ演出する。保存した対局を局の途中から再開したときは配り直さない */
export function useDealFlow(s: GameState, landscape: boolean) {
  const fresh = s.phase.type === 'draw' && s.drawIndex === 52 && s.discardSeq === 0
  const [state, setState] = useState(() => ({ round: s.roundNo, step: fresh && !reduced() ? 0 : 6 }))
  const step = state.round === s.roundNo ? state.step : fresh && !reduced() ? 0 : 6
  const active = fresh && step < 6
  useEffect(() => {
    if (!active || !landscape) return
    const timer = window.setTimeout(() => setState({ round: s.roundNo, step: step + 1 }), DEAL_DURATIONS[step] * motionScale())
    return () => window.clearTimeout(timer)
  }, [active, landscape, s.roundNo, step])
  return { active, count: active ? DEAL_COUNTS[step] : 14, unsorted: active && step < 5 }
}

// ---------- 共通の部品 ----------
/** 席ごとの画面上の位置（％）。発声・和了の文字と、点数移動の枠に使う */
const CALL_POS = [
  [50, 64],
  [70, 45],
  [46, 30],
  [30, 45],
]
const RIVER_POS = [
  [50, 60],
  [62, 45],
  [50, 33],
  [38, 45],
]
const SCORE_POS = [
  [50, 74],
  [70, 50],
  [50, 26],
  [30, 50],
]

function WinHand({ win }: { win: WinRecord }) {
  const closed = sortTiles(win.hand.filter((t) => t !== win.tile), new Set(win.hand.filter(isRedTile)))
  return (
    <div className="fx-win-hand">
      {closed.map((t) => (
        <TileView key={t} kind={kindOf(t)} red={isRedTile(t)} />
      ))}
      <span className="fx-tile-gap" />
      <TileView kind={kindOf(win.tile)} red={isRedTile(win.tile)} className="tile-win" />
      {win.melds.map((m, i) => (
        <MeldView key={i} meld={m} seat={win.winner} small />
      ))}
    </div>
  )
}

function yakuRows(win: WinRecord) {
  const r = win.result
  const rows = r.yaku.map((y) => ({ name: y.name, value: y.yakuman ? (y.yakuman > 1 ? 'ダブル役満' : '役満') : `${y.han}翻` }))
  if (!r.yakuman) for (const [name, n] of [['ドラ', r.dora], ['赤ドラ', r.aka], ['裏ドラ', r.ura]] as const) if (n > 0) rows.push({ name, value: `${n}翻` })
  return rows
}
const scoreText = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '±0')
const pos = ([x, y]: number[]): CSSProperties => ({ left: `${x}%`, top: `${y}%` })

// ---------- 和了の発声（ロン・ツモ） ----------
// 動画：操作から約0.8秒で筆文字が墨の飛沫と一緒に出て0.8秒ほど留まり、
// 続いて放銃牌（ツモは和了牌）に青白い光が落ちる。約3.7秒で和了画面へ
const INTRO = { call: 550, beam: 1650, end: 3000 }

function WinIntro({ s, onDone }: { s: GameState; onDone: () => void }) {
  const res = s.roundResult!
  const [step, skip] = useTimeline([INTRO.call, INTRO.beam, INTRO.end])
  const done = useRef(false)
  useEffect(() => {
    if (step >= 1 && !done.current) {
      done.current = true
      const tsumo = res.wins[0].from === null
      playSound(tsumo ? 'tsumo' : 'ron', { self: res.wins.some((w) => w.winner === 0) })
    }
    if (step >= 3) onDone()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  const first = res.wins[0]
  const beamSeat = first.from === null ? first.winner : first.from
  return (
    <div className="fx-layer fx-win-intro" role="dialog" aria-label="和了演出" onClick={() => (step < 3 ? skip() : onDone())}>
      <div className="fx-reveal-hand">
        <WinHand win={first} />
      </div>
      {step >= 1
        ? res.wins.map((w) => (
            <div key={w.winner} className={`fx-emblem ${w.from === null ? 'fx-emblem-tsumo' : 'fx-emblem-ron'}`} style={pos(CALL_POS[w.winner])}>
              <span className="fx-ink" aria-hidden="true" />
              <b>{w.from === null ? 'ツモ' : 'ロン'}</b>
              <small>{displayName(s, w.winner)}</small>
            </div>
          ))
        : null}
      {step >= 2 ? <div className="fx-beam" style={pos(RIVER_POS[beamSeat])} aria-hidden="true" /> : null}
      <button className="fx-skip" onClick={(e) => { e.stopPropagation(); skip(); onDone() }}>スキップ</button>
    </div>
  )
}

// ---------- 流局 ----------
function DrawIntro({ s, onDone }: { s: GameState; onDone: () => void }) {
  const res = s.roundResult!
  const [step, skip] = useTimeline([1700])
  useEffect(() => {
    if (step >= 1) onDone()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  return (
    <div className="fx-layer fx-draw-intro" role="dialog" aria-label="流局" onClick={() => { skip(); onDone() }}>
      <div className="fx-draw-title">{res.title}</div>
      <div className="fx-tenpai-row">
        {s.players.map((_, i) => (res.type === 'draw' ? (
          <span key={i} className={res.tenpai[i] ? 'fx-tenpai' : 'fx-noten'} style={pos(CALL_POS[i])}>
            {res.tenpai[i] ? '聴牌' : '不聴'}
          </span>
        ) : null))}
      </div>
    </div>
  )
}

// ---------- 和了画面 ----------
// 動画：斜めの帯が左から入り、上に和了形とドラ。役は約0.45秒ごとに1行、
// 最後の役から約0.8秒で翻・符、さらに約0.75秒で点数が大きく出る
function WinPanel({ s, win, index, total, onNext, onDetails }: { s: GameState; win: WinRecord; index: number; total: number; onNext: () => void; onDetails: () => void }) {
  const res = s.roundResult!
  const rows = yakuRows(win)
  const yakuStart = 700
  const yakuGap = 450
  const times = [...rows.map((_, i) => yakuStart + i * yakuGap)]
  const lastYaku = times.length ? times[times.length - 1] : yakuStart
  times.push(lastYaku + 800, lastYaku + 1550, lastYaku + 1900)
  const [step, skip] = useTimeline(times)
  const revealed = Math.min(rows.length, step)
  const showHan = step > rows.length
  const showPoints = step > rows.length + 1
  const showButton = step > rows.length + 2
  const prevStep = useRef(-1)
  useEffect(() => {
    // 帯が出たとき：和了手牌の音。1段階ずつ進んだときだけ役・翻符・点数の音（スキップで一斉に鳴らさない）
    if (prevStep.current < 0) playSound('winHand')
    else if (step === prevStep.current + 1 && step <= rows.length + 2) playSound('yakuLine', { vel: step > rows.length ? 1 : 0.85 })
    prevStep.current = step
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  const r = win.result
  const isDealer = seatWindIndex(s, win.winner) === 0
  const tsumo = win.from === null
  const points = paymentLabel(r.base, isDealer, tsumo)
  const m = points.match(/^([\d-]+)(点.*)$/)
  return (
    <div className="fx-layer fx-result" role="dialog" aria-label="和了結果" onClick={() => (!showButton ? skip() : undefined)}>
      <div className="fx-band" key={index}>
        <div className="fx-band-inner">
          <div className="fx-winner">
            <div className={`fx-winner-call ${tsumo ? 'fx-emblem-tsumo' : 'fx-emblem-ron'}`}>{tsumo ? 'ツモ' : 'ロン'}</div>
            <div className="fx-winner-name">{s.players[win.winner].cpu ? <CpuAvatar className="final-ava big" profileId={s.players[win.winner].cpu!.profileId} real={s.players[win.winner].cpu!.real} avatarId={s.players[win.winner].cpu!.avatarId} mark={s.players[win.winner].cpu!.icon} color={s.players[win.winner].cpu!.color} label={displayName(s, win.winner)} /> : null}{displayName(s, win.winner)}</div>
            {!tsumo ? <div className="fx-winner-from">{displayName(s, win.from!)}から</div> : null}
            {total > 1 ? <div className="fx-winner-count">{index + 1} / {total}</div> : null}
          </div>
          <div className="fx-band-main">
            <WinHand win={win} />
            <div className="fx-dora-row">
              <span>ドラ</span>
              {res.doraIndicators.map((t) => <TileView key={t} kind={kindOf(t)} red={isRedTile(t)} />)}
              {s.players[win.winner].riichi && res.uraIndicators.length > 0 ? (
                <>
                  <span>裏ドラ</span>
                  {res.uraIndicators.map((t) => <TileView key={t} kind={kindOf(t)} red={isRedTile(t)} />)}
                </>
              ) : null}
            </div>
            <div className="fx-yaku-area">
              <div className="fx-yaku-list">
                {rows.slice(0, revealed).map((y, i) => (
                  <div className="fx-yaku" key={i}>
                    <span>{y.name}</span>
                    <b>{y.value}</b>
                  </div>
                ))}
              </div>
              <div className={`fx-han ${showHan ? 'on' : ''}`}>
                {showHan ? (
                  r.yakuman ? <b className="fx-han-limit">{r.limit}</b> : (
                    <>
                      <b>{r.han}<small>翻</small></b>
                      <span>{r.fu}符</span>
                    </>
                  )
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
      {showPoints ? (
        <div className="fx-points">
          {r.limit && !r.yakuman ? <em>{r.limit}</em> : null}
          <strong>{m ? m[1] : points}</strong>
          <span>{m ? m[2] : ''}</span>
        </div>
      ) : null}
      <div className="fx-footer">
        <button onClick={(e) => { e.stopPropagation(); onDetails() }}>詳細・振り返り</button>
        {showButton ? (
          <button className="fx-confirm" onClick={(e) => { e.stopPropagation(); onNext() }}>確認</button>
        ) : (
          <button className="fx-confirm fx-ghost" onClick={(e) => { e.stopPropagation(); skip() }}>スキップ</button>
        )}
      </div>
    </div>
  )
}

// ---------- 点数移動 ----------
// 動画：4人の枠が卓の中央にひし形に並び、0.3秒後に矢印と増減、約1.1秒から1.2秒かけて
// 点数が動く。その後いったん順位が消え、新しい順位が出る。最後に「確認」
const SCORE = { arrows: 300, count: 1100, countDur: 1200, hide: 2450, ranks: 2850, button: 3300 }

function ScoreTransfer({ s, onNext, onDetails }: { s: GameState; onNext: () => void; onDetails: () => void }) {
  const res = s.roundResult!
  const [progress, setProgress] = useState(() => (reduced() ? 1 : 0))
  const [step, skipSteps] = useTimeline([SCORE.arrows, SCORE.count, SCORE.hide, SCORE.ranks, SCORE.button])
  const skipRef = useRef(false)
  const before = ranking(s, res.scoresBefore)
  const after = ranking(s, res.scoresAfter)
  const changed = s.players.some((_, i) => before.indexOf(i) !== after.indexOf(i))
  const moved = res.scoreDelta.some((d) => d !== 0)
  useEffect(() => {
    if (step < 2 || reduced() || skipRef.current) return
    if (moved) playSound('scoreCount')
    let id = 0
    const start = performance.now()
    const dur = SCORE.countDur * motionScale()
    const tick = (now: number) => {
      if (skipRef.current) return
      const t = Math.min(1, (now - start) / dur)
      setProgress(1 - Math.pow(1 - t, 3))
      if (t < 1) id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step >= 2])
  const skip = () => {
    skipRef.current = true
    setProgress(1)
    skipSteps()
  }
  const finished = step >= 5
  const arrows = res.wins.flatMap((w) => (w.from === null ? [0, 1, 2, 3].filter((i) => i !== w.winner) : [w.from]).map((from) => ({ from, to: w.winner })))
  const label = `${roundLabel(s)}${s.honba > 0 ? `　${s.honba}本場` : ''}`
  return (
    <div className="fx-layer fx-score-transfer" role="dialog" aria-label="点数移動" onClick={() => (!finished ? skip() : undefined)}>
      <h2>{label}{res.type === 'win' ? '' : `　${res.title}`}</h2>
      {step >= 1 ? (
        <svg className="fx-score-arrows" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="fxArrowGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#e9fbff" stopOpacity=".25" />
              <stop offset="1" stopColor="#ffffff" />
            </linearGradient>
            <marker id="fxArrow" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto">
              <path d="M0 0L4 2L0 4Z" fill="#f2fdff" />
            </marker>
          </defs>
          {arrows.map(({ from, to }, i) => {
            const [x, y] = SCORE_POS[from]
            const [a, b] = SCORE_POS[to]
            return <line key={i} x1={x + (a - x) * 0.24} y1={y + (b - y) * 0.24} x2={x + (a - x) * 0.74} y2={y + (b - y) * 0.74} stroke="#f2fdff" strokeWidth=".7" markerEnd="url(#fxArrow)" />
          })}
        </svg>
      ) : null}
      {s.players.map((_p, i) => {
        const oldRank = before.indexOf(i) + 1
        const newRank = after.indexOf(i) + 1
        const rankHidden = changed && step >= 3 && step < 4
        const rank = step >= 4 ? newRank : oldRank
        const delta = res.scoreDelta[i]
        const shown = progress === 1 ? res.scoresAfter[i] : Math.round(res.scoresBefore[i] + (res.scoresAfter[i] - res.scoresBefore[i]) * progress)
        const rest = Math.round(delta * (1 - progress))
        return (
          <div key={i} className={`fx-seat-score fx-seat-score-${i} ${i === 0 ? 'fx-self' : ''}`} style={pos(SCORE_POS[i])}>
            <small className="fx-seat-name">{s.players[i].cpu ? <CpuAvatar className="final-ava sm" profileId={s.players[i].cpu!.profileId} real={s.players[i].cpu!.real} avatarId={s.players[i].cpu!.avatarId} mark={s.players[i].cpu!.icon} color={s.players[i].cpu!.color} label={displayName(s, i)} /> : null}{displayName(s, i)}</small>
            <div className="fx-seat-row">
              <b key={`${rank}-${rankHidden}`} className={`fx-rank ${rankHidden ? 'fx-rank-hide' : ''} ${step >= 4 && newRank !== oldRank ? 'fx-rank-change' : ''}`}>
                {rank}
                <small>位</small>
              </b>
              <strong>{shown}</strong>
            </div>
            {step >= 1 && delta !== 0 && (progress < 1 || step < 3) ? (
              <span className={`fx-delta ${delta >= 0 ? 'fx-positive' : 'fx-negative'}`}>{scoreText(progress < 1 && step >= 2 ? rest : delta)}</span>
            ) : null}
          </div>
        )
      })}
      <div className="fx-footer">
        <button onClick={(e) => { e.stopPropagation(); onDetails() }}>詳細・振り返り</button>
        {finished ? (
          <button className="fx-confirm" onClick={(e) => { e.stopPropagation(); onNext() }}>{s.next?.over ? '最終結果へ' : '確認'}</button>
        ) : (
          <button className="fx-confirm fx-ghost" onClick={(e) => { e.stopPropagation(); skip() }}>スキップ</button>
        )}
      </div>
    </div>
  )
}

// ---------- 局の結果の流れ ----------
export function RoundFlow({ s, onNext, details }: { s: GameState; onNext: () => void; details: ReactNode }) {
  const res = s.roundResult!
  const [stage, setStage] = useState<'intro' | 'win' | 'scores' | 'details'>(() => (reduced() ? (res.wins.length ? 'win' : 'scores') : 'intro'))
  const [index, setIndex] = useState(0)
  useEffect(() => {
    // 演出を飛ばす設定でも、ロン・ツモの音は鳴らす
    if (reduced() && res.wins.length) playSound(res.wins[0].from === null ? 'tsumo' : 'ron', { self: res.wins.some((w) => w.winner === 0) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (stage === 'details') return <>{details}</>
  if (stage === 'intro') {
    if (res.wins.length) return <WinIntro s={s} onDone={() => setStage('win')} />
    return <DrawIntro s={s} onDone={() => setStage('scores')} />
  }
  if (stage === 'scores' || !res.wins[index]) return <ScoreTransfer s={s} onNext={onNext} onDetails={() => setStage('details')} />
  return (
    <WinPanel
      key={index}
      s={s}
      win={res.wins[index]}
      index={index}
      total={res.wins.length}
      onDetails={() => setStage('details')}
      onNext={() => (index + 1 < res.wins.length ? setIndex(index + 1) : setStage('scores'))}
    />
  )
}

// ---------- 終局 ----------
// 動画：「終局」の文字のあと約1.6秒で1位の帯が入り、約0.75秒ごとに2位〜4位。最後に「確認」
const FINAL = { first: 1500, gap: 750 }

export function FinalFlow({ s, details, onAgain, onTitle, onReport, onCoach }: { s: GameState; details: ReactNode; onAgain: () => void; onTitle: () => void; onReport?: () => void; onCoach?: () => void }) {
  const [detail, setDetail] = useState(false)
  const f = s.final!
  const times = [0, 1, 2, 3].map((i) => FINAL.first + i * FINAL.gap)
  times.push(times[3] + 600)
  const [shown, skip] = useTimeline(times)
  const prev = useRef(0)
  useEffect(() => {
    if (shown > prev.current && shown <= 4 && shown - prev.current === 1) playSound('yakuLine', { vel: shown === 1 ? 1 : 0.8 })
    prev.current = shown
  }, [shown])
  if (detail) return <>{details}</>
  const rows = Math.min(4, shown)
  return (
    <div className="fx-layer fx-final" role="dialog" aria-label="終局結果" onClick={() => (shown < 5 ? skip() : undefined)}>
      <h2 className="fx-final-title">終局</h2>
      <div className="fx-final-list">
        {f.order.slice(0, rows).map((seat, i) => (
          <div className={`fx-final-row fx-final-${i} ${seat === 0 ? 'fx-self' : ''}`} key={seat} style={{ '--i': i } as CSSProperties}>
            <b className="fx-final-rank">
              {i + 1}
              <small>位</small>
            </b>
            <span className="fx-final-name">{s.players[seat].cpu ? <CpuAvatar className="final-ava" profileId={s.players[seat].cpu!.profileId} real={s.players[seat].cpu!.real} avatarId={s.players[seat].cpu!.avatarId} mark={s.players[seat].cpu!.icon} color={s.players[seat].cpu!.color} label={displayName(s, seat)} /> : null}{displayName(s, seat)}</span>
            <strong>{f.scores[seat]}</strong>
            <em className={f.points[seat] >= 0 ? 'fx-positive' : 'fx-negative'}>
              {f.points[seat] >= 0 ? '+' : ''}
              {f.points[seat].toFixed(1)}
            </em>
          </div>
        ))}
      </div>
      <div className="fx-footer">
        {shown < 5 ? (
          <button className="fx-confirm fx-ghost" onClick={(e) => { e.stopPropagation(); skip() }}>スキップ</button>
        ) : (
          <>
            <button onClick={() => setDetail(true)}>詳細</button>
            {onReport ? <button onClick={onReport}>分析レポート</button> : null}
            {onCoach ? <button onClick={onCoach} data-testid="final-coach">コーチの復習</button> : null}
            <button onClick={onTitle}>タイトルへ</button>
            <button className="fx-confirm" onClick={onAgain}>もう一度遊ぶ</button>
          </>
        )}
      </div>
    </div>
  )
}
