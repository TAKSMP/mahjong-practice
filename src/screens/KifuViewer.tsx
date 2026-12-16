// 牌譜ビューア：記録した対局を、全員の手牌を開けた状態で1手ずつ再生する

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { TileView } from '../components/Tile'
import { displayName, doraIndicators, liveRemaining, roundLabel, seatWindIndex, WIND_JP, type GameState } from '../engine/game'
import { kindLabel, kindOf, type Tile } from '../engine/tiles'
import { decodeOp, replayRound, type Frame, type Kifu } from '../learn/kifu'
import { VERDICT_JP, type GameReport } from '../report/report'
import { playSound } from '../sound'

/** 開いたときの場面：局（通算の局数）と、そのなかの何打目の前か／鳴きの判断か */
export interface KifuTarget {
  rn: number
  turn: number
  call?: boolean
}

const MELD_JP: Record<string, string> = { chi: 'チー', pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' }

/** 局の各局面に「自分の評価済みの打牌がいくつ済んだか」を付ける（レポートの何打目と対応させる） */
function myCounts(frames: Frame[]): number[] {
  const out: number[] = []
  let n = 0
  frames.forEach((f, i) => {
    if (i > 0 && f.seat === 0 && f.op && (f.op[0] === 'D' || f.op[0] === 'R') && !frames[i - 1].s.players[0].riichi) n++
    out.push(n)
  })
  return out
}

function locate(frames: Frame[], counts: number[], t: KifuTarget): number {
  for (let i = 0; i < frames.length; i++) {
    const s = frames[i].s
    if (t.call) {
      if (s.phase.type === 'response' && s.phase.options[0] && counts[i] === t.turn) return i
    } else if (s.phase.type === 'action' && s.turn === 0 && counts[i] === t.turn - 1 && !s.players[0].riichi) return i
  }
  return 0
}

function opText(s: GameState, f: Frame): string {
  if (!f.op) return '配牌'
  const d = decodeOp(f.op)
  const who = displayName(s, f.seat)
  if (d.kind === 'draw') {
    const t = s.players[f.seat].drawn
    return `${who} ツモ${t !== null ? ` ${kindLabel(kindOf(t))}` : ''}`
  }
  if (d.kind === 'turn') {
    const a = d.a
    if (a.type === 'discard') return `${who} ${a.riichi ? 'リーチ ' : ''}打 ${kindLabel(kindOf(a.tile))}`
    if (a.type === 'tsumo') return `${who} ツモ和了`
    if (a.type === 'ankan') return `${who} 暗槓 ${kindLabel(a.kind)}`
    if (a.type === 'kakan') return `${who} 加槓 ${kindLabel(a.kind)}`
    return `${who} 九種九牌`
  }
  const jp = { pass: '見送り', ron: 'ロン', pon: 'ポン', chi: 'チー', minkan: 'カン' }[d.a.type]
  return `${displayName(s, d.seat)} ${jp}`
}

function Seat({ s, seat, last, pos, mark }: { s: GameState; seat: number; last: { seat: number; idx: number } | null; pos: string; mark?: { pick?: Tile; best?: number } }) {
  const p = s.players[seat]
  const red = new Set(s.redTiles)
  const T = ({ t, cls, side, dim }: { t: Tile; cls: string; side?: boolean; dim?: boolean }) => <TileView kind={kindOf(t)} red={red.has(t)} className={cls} sideways={side} dim={dim} />
  let bestDone = false
  const hc = (t: Tile) => {
    if (mark?.pick === t) return 'kf-th kf-pick'
    if (mark?.best !== undefined && !bestDone && kindOf(t) === mark.best && kindOf(mark.pick ?? -1) !== mark.best) {
      bestDone = true
      return 'kf-th kf-best'
    }
    return 'kf-th'
  }
  const hand = p.drawn !== null ? p.hand.filter((t) => t !== p.drawn) : p.hand
  const wind = seatWindIndex(s, seat)
  const turnNow = s.turn === seat && (s.phase.type === 'action' || s.phase.type === 'draw')
  return (
    <div className={`kf-seat kf-${pos} ${turnNow ? 'turn' : ''}`}>
      <div className="kf-head">
        <span className={`kf-wind ${wind === 0 ? 'dealer' : ''}`}>{WIND_JP[wind]}</span>
        <b>{displayName(s, seat)}</b>
        <span className="kf-score">{p.score.toLocaleString()}</span>
        {p.riichi ? <span className="kf-riichi">リーチ</span> : null}
      </div>
      <div className="kf-hand">
        {hand.map((t) => (
          <T key={t} t={t} cls={hc(t)} />
        ))}
        {p.drawn !== null && p.hand.includes(p.drawn) ? (
          <span className="kf-drawn">
            <T t={p.drawn} cls={hc(p.drawn)} />
          </span>
        ) : null}
        {p.melds.map((m, i) => (
          <span key={i} className="kf-meld" title={MELD_JP[m.type]}>
            {m.tiles.map((t, j) => (
              <T key={j} t={t} cls="kf-th" side={m.called === t} />
            ))}
          </span>
        ))}
      </div>
      <div className="kf-river">
        {p.discards.map((d, i) => (
          <span key={i} className={last && last.seat === seat && last.idx === i ? 'kf-last' : ''}>
            <T t={d.tile} cls="kf-tr" side={p.riichiIndex === i && (p.riichi || p.riichiPending)} dim={d.calledBy !== null} />
          </span>
        ))}
      </div>
    </div>
  )
}

export function KifuViewer({ kifu, report, target, onClose }: { kifu: Kifu; report?: GameReport; target?: KifuTarget; onClose: () => void }) {
  const startRi = Math.max(0, target ? kifu.rounds.findIndex((r) => r.start.roundNo === target.rn) : 0)
  const [ri, setRi] = useState(startRi)
  const frames = useMemo(() => replayRound(kifu.rounds[ri]), [kifu, ri])
  const counts = useMemo(() => myCounts(frames), [frames])
  const [fi, setFi] = useState(() => (target && kifu.rounds[startRi]?.start.roundNo === target.rn ? locate(frames, counts, target) : 0))
  const [playing, setPlaying] = useState(false)
  const f = frames[Math.min(fi, frames.length - 1)]
  const s = f.s
  const atEnd = fi >= frames.length - 1

  useEffect(() => {
    if (!playing) return
    if (atEnd) {
      setPlaying(false)
      return
    }
    const id = setTimeout(() => setFi((i) => i + 1), 650)
    return () => clearTimeout(id)
  }, [playing, fi, atEnd])

  const goRound = (d: number) => {
    const n = ri + d
    if (n < 0 || n >= kifu.rounds.length) return
    playSound('tap')
    setPlaying(false)
    setRi(n)
    setFi(0)
  }
  const jun = (x: GameState) => x.players[x.dealer].discards.length
  const goJun = (d: number) => {
    setPlaying(false)
    const cur = jun(s)
    if (d > 0) {
      const j = frames.findIndex((x, i) => i > fi && jun(x.s) > cur)
      setFi(j < 0 ? frames.length - 1 : j)
    } else {
      // ひとつ前の巡の先頭へ（いまが巡の途中なら、この巡の先頭へ）
      const want = frames.slice(0, fi).some((x) => jun(x.s) === cur) && frames.findIndex((x) => jun(x.s) === cur) < fi ? cur : cur - 1
      const j = frames.findIndex((x) => jun(x.s) === Math.max(0, want))
      setFi(Math.max(0, j))
    }
  }
  const step = (d: number) => {
    setPlaying(false)
    setFi((i) => Math.max(0, Math.min(frames.length - 1, i + d)))
  }

  // 直前に切られた牌（河で強調する）
  let last: { seat: number; idx: number } | null = null
  if (f.op && (f.op[0] === 'D' || f.op[0] === 'R')) last = { seat: f.seat, idx: s.players[f.seat].discards.length - 1 }
  else if (s.phase.type === 'response') last = { seat: s.phase.from, idx: s.players[s.phase.from].discards.length - 1 }

  // レポートの評価（自分の打牌のとき）
  const repRound = report?.rounds.find((r) => r.rn === s.roundNo)
  let verdict: { text: string; cls: string } | null = null
  if (repRound && f.seat === 0 && f.op && (f.op[0] === 'D' || f.op[0] === 'R') && counts[fi] > counts[fi - 1]) {
    const d = repRound.decisions[counts[fi] - 1]
    if (d) verdict = { cls: `v-${d.verdict}`, text: `評価：${VERDICT_JP[d.verdict]}${d.best !== d.chosen ? `（AI推奨：${kindLabel(d.best)}）` : ''}` }
  }
  // 次の手が自分の打牌なら、切る牌（赤）と AI推奨（緑）を手牌に示す
  let mark: { pick?: Tile; best?: number } | undefined
  let hint: string | null = null
  const nx = frames[fi + 1]
  if (nx && nx.seat === 0 && nx.op && (nx.op[0] === 'D' || nx.op[0] === 'R')) {
    const d = decodeOp(nx.op)
    if (d.kind === 'turn' && d.a.type === 'discard') {
      mark = { pick: d.a.tile }
      const dec = counts[fi + 1] > counts[fi] ? repRound?.decisions[counts[fi + 1] - 1] : undefined
      if (dec && dec.best !== dec.chosen) mark.best = dec.best
      hint = dec ? `次の打牌：${VERDICT_JP[dec.verdict]}` : null
    }
  }
  const res = s.phase.type === 'roundEnd' || s.phase.type === 'gameEnd' ? s.roundResult : null

  return createPortal(
    <div className="kf-root" role="dialog" aria-label="牌譜">
      <div className="kf-table">
        <Seat s={s} seat={2} last={last} pos="top" />
        <Seat s={s} seat={3} last={last} pos="left" />
        <div className="kf-center">
          <b className="kf-round">
            {roundLabel(s)} {s.honba}本場
          </b>
          <span>
            残り{liveRemaining(s)}枚{s.riichiSticks ? `・供託${s.riichiSticks}` : ''}
          </span>
          <span className="kf-dora">
            ドラ表示
            {doraIndicators(s).map((t, i) => (
              <TileView key={i} kind={kindOf(t)} red={s.redTiles.includes(t)} className="kf-tr" />
            ))}
          </span>
          <span className="kf-act">{opText(s, f)}</span>
          {verdict ? <span className={`kf-verdict ${verdict.cls}`}>{verdict.text}</span> : null}
          {mark ? (
            <span className="kf-legend">
              <i className="sn-dot pick" />切った牌{mark.best !== undefined ? <><i className="sn-dot best" />AI推奨</> : null}
            </span>
          ) : null}
          {hint ? <span className="kf-hint">{hint}</span> : null}
          {res ? (
            <span className="kf-result">
              {res.title}
              <small>{res.scoreDelta.map((d, seat) => (d ? `${displayName(s, seat)} ${d > 0 ? '+' : ''}${d}` : '')).filter(Boolean).join('・')}</small>
            </span>
          ) : null}
        </div>
        <Seat s={s} seat={1} last={last} pos="right" />
        <Seat s={s} seat={0} last={last} pos="me" mark={mark} />
      </div>
      <div className="kf-bar">
        <button type="button" className="kf-close" onClick={onClose} aria-label="閉じる">
          ✕
        </button>
        <div className="kf-grp">
          <button type="button" onClick={() => goRound(-1)} disabled={ri === 0} aria-label="前の局">⏮</button>
          <span className="kf-lab">{roundLabel(kifu.rounds[ri].start)}{kifu.rounds[ri].start.honba ? `${kifu.rounds[ri].start.honba}本` : ''}</span>
          <button type="button" onClick={() => goRound(1)} disabled={ri >= kifu.rounds.length - 1} aria-label="次の局">⏭</button>
        </div>
        <div className="kf-grp">
          <button type="button" onClick={() => goJun(-1)} disabled={fi === 0} aria-label="前の巡">⏪</button>
          <span className="kf-lab">{jun(s)}巡目</span>
          <button type="button" onClick={() => goJun(1)} disabled={atEnd} aria-label="次の巡">⏩</button>
        </div>
        <div className="kf-grp">
          <button type="button" onClick={() => step(-1)} disabled={fi === 0} aria-label="1手もどる">◀</button>
          <button type="button" className="kf-play" onClick={() => setPlaying(!playing)} disabled={atEnd} aria-label={playing ? '止める' : '再生'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button type="button" onClick={() => step(1)} disabled={atEnd} aria-label="1手すすむ">▶|</button>
        </div>
        <span className="kf-pos">
          {fi + 1}/{frames.length}
        </span>
      </div>
    </div>,
    document.body,
  )
}
