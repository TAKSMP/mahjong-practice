// AI分析レポート画面（対局後の振り返り）

import { createContext, useContext, useMemo, useState } from 'react'
import { kifuIds, loadKifu } from '../learn/kifu'
import { KifuViewer, type KifuTarget } from './KifuViewer'
import { loadCpuLog } from '../learn/cpuLog'
import { TileView } from '../components/Tile'
import { SnapBoard, type SnapMark } from './SnapBoard'
import type { Snap } from '../learn/snapshot'
import { kindLabel } from '../engine/tiles'
import { summarize, VERDICT_JP, type GameReport, type Mistake } from '../report/report'
import { CATEGORY_JP, categoryScores, extractScenes, SCENE_JP, type CategoryScore, type Scene } from '../learn/replayAnalyzer'

interface Props {
  reports: GameReport[]
  /** 最初に開くレポート（終局直後など）。なければ一覧から */
  initialId?: string | null
  onBack: () => void
}

const fmtDate = (t: number) => {
  const d = new Date(t)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '±0')

/** 牌譜を開く（この対局の牌譜が残っているときだけ） */
const KifuCtx = createContext<((t: KifuTarget) => void) | null>(null)

/** 場の状況を持つケースは、タップでそのときの場を開く（牌譜が残っていれば、そこから前後の流れも見られる） */
function useSnap(sn: Snap | undefined, mark: SnapMark, target?: KifuTarget) {
  const openKifu = useContext(KifuCtx)
  const kf = openKifu && target ? () => openKifu(target) : null
  const [open, setOpen] = useState(false)
  const can = !!sn || !!kf
  const go = () => (sn ? setOpen(true) : kf?.())
  const cls = can ? ' rp-tappable' : ''
  const bind = can ? { role: 'button' as const, tabIndex: 0, onClick: go, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') go() } } : {}
  const hint = can ? <span className="rp-snap-hint">{sn ? '場の状況を見る ›' : '牌譜で見る ›'}</span> : null
  const board = sn && open ? <SnapBoard sn={sn} mark={mark} onClose={() => setOpen(false)} onKifu={kf ? () => { setOpen(false); kf() } : undefined} /> : null
  return { cls, bind, hint, board }
}

function MistakeItem({ m }: { m: Mistake }) {
  const d = m.decision
  const sv = useSnap(d.m?.snap, { chosen: d.chosen, best: d.best, label: `${m.roundLabel} ${m.turn}打目` }, m.rn !== undefined ? { rn: m.rn, turn: m.turn } : undefined)
  return (
    <div className={`rp-mistake${sv.cls}`} {...sv.bind} data-testid="rp-mistake">
      {sv.board}
      <div className="rp-mistake-head">
        <span className={`vbadge v-${d.verdict}`}>{VERDICT_JP[d.verdict]}</span>
        <span className="rp-where">
          {m.roundLabel} {m.turn}打目
        </span>
        {sv.hint}
      </div>
      <div className="rp-swap">
        <span className="rp-swap-item">
          <TileView kind={d.chosen} className="tile-xs" />
          <small>あなた：{kindLabel(d.chosen)}</small>
        </span>
        {d.best !== d.chosen ? (
          <>
            <span className="rp-arrow">→</span>
            <span className="rp-swap-item">
              <TileView kind={d.best} className="tile-xs" />
              <small>AI推奨：{kindLabel(d.best)}</small>
            </span>
          </>
        ) : null}
      </div>
      {d.line ? <div className="rp-reason">{d.line}</div> : null}
    </div>
  )
}

function CategoryRow({ c }: { c: CategoryScore }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`rp-cat ${open ? 'open' : ''}`}>
      <button className="rp-cat-head" onClick={() => setOpen(!open)} aria-expanded={open} data-testid={`rp-cat-${c.cat}`}>
        <span className="rp-cat-name">{CATEGORY_JP[c.cat]}</span>
        <span className="rp-bar" aria-label={c.score === null ? 'データ不足' : `${c.score}点`}>
          {c.score !== null ? <span className={`rp-bar-fill ${c.score < 50 ? 'low' : c.score < 75 ? 'mid' : ''}`} style={{ width: `${c.score}%` }} /> : null}
        </span>
        <span className="rp-cat-score">{c.score === null ? '－' : c.score}</span>
        <span className="rp-cat-n">{c.resultBased ? '結果' : `${c.n}回`}</span>
      </button>
      {open ? (
        <ul className="rp-cat-basis">
          {c.basis.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function SceneItem({ sc }: { sc: Scene }) {
  const sv = useSnap(sc.snap, sc.kind === 'call' ? { callTile: sc.chosen, label: `${sc.roundLabel} ${sc.turn}打目のあと` } : { chosen: sc.chosen, best: sc.best, label: `${sc.roundLabel} ${sc.turn}打目` }, sc.rn !== undefined ? { rn: sc.rn, turn: sc.kind === 'allLast' ? 1 : sc.turn, call: sc.kind === 'call' } : undefined)
  return (
    <div className={`rp-scene sc-${sc.kind}${sv.cls}`} {...sv.bind} data-testid="rp-scene">
      {sv.board}
      <div className="rp-mistake-head">
        <span className="rp-scene-tag">{SCENE_JP[sc.kind]}</span>
        <span className="rp-where">
          {sc.roundLabel}
          {sc.turn > 0 ? ` ${sc.turn}打目${sc.kind === 'call' ? 'のあと' : ''}` : ' 開始時'}
        </span>
        {sv.hint}
      </div>
      <b className="rp-scene-title">{sc.title}</b>
      {sc.chosen !== undefined && sc.kind !== 'allLast' ? (
        <div className="rp-swap">
          <span className="rp-swap-item">
            <TileView kind={sc.chosen} className="tile-xs" />
            <small>{sc.kind === 'call' ? '鳴ける牌' : `あなた：${kindLabel(sc.chosen)}`}</small>
          </span>
          {sc.best !== undefined && sc.best !== sc.chosen ? (
            <>
              <span className="rp-arrow">→</span>
              <span className="rp-swap-item">
                <TileView kind={sc.best} className="tile-xs" />
                <small>AI推奨：{kindLabel(sc.best)}</small>
              </span>
            </>
          ) : null}
        </div>
      ) : null}
      {sc.lines.map((l, i) => (
        <div key={i} className="rp-reason">
          {l}
        </div>
      ))}
    </div>
  )
}

const SEAT_JP = ['あなた', '下家', '対面', '上家']

/** CPU の思考ログ（終局後にだけ見られる。直近3対局を保存） */
function CpuLogSection({ reportId }: { reportId: string }) {
  const log = useMemo(() => loadCpuLog(reportId), [reportId])
  const [open, setOpen] = useState(false)
  const [round, setRound] = useState('')
  const [seat, setSeat] = useState(-1)
  const [limit, setLimit] = useState(30)
  if (!log) return <p className="rp-note">CPUの思考ログはありません（思考ログは、この機能を入れたあとの直近3対局だけ保存しています）。</p>
  const rounds = [...new Set(log.map((e) => e.r))]
  const seats = [...new Set(log.map((e) => e.seat))].sort((a, b) => b - a)
  const list = log.filter((e) => (!round || e.r === round) && (seat < 0 || e.seat === seat))
  return (
    <section className="rp-card" data-testid="rp-cpulog">
      <h3>CPUの思考ログ</h3>
      {!open ? (
        <button className="btn rp-log-open" onClick={() => setOpen(true)} data-testid="rp-cpulog-open">
          🔮 CPUの考えを見る（{log.length}件）
        </button>
      ) : (
        <>
          <div className="rp-log-filters">
            <select value={round} onChange={(e) => { setRound(e.target.value); setLimit(30) }} aria-label="局">
              <option value="">すべての局</option>
              {rounds.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <span className="rp-log-seats">
              <button className={seat < 0 ? 'on' : ''} onClick={() => { setSeat(-1); setLimit(30) }}>全員</button>
              {seats.map((x) => (
                <button key={x} className={seat === x ? 'on' : ''} onClick={() => { setSeat(x); setLimit(30) }}>
                  {SEAT_JP[x]}
                </button>
              ))}
            </span>
          </div>
          <div className="rp-log-list">
            {list.slice(0, limit).map((e, i) => (
              <div key={i} className="rp-log">
                <div className="rp-log-head">
                  <span className="rp-where">
                    {e.r}　{SEAT_JP[e.seat]}・{e.name}　{e.turn}打目
                  </span>
                  <b>{e.act}</b>
                </div>
                <div className="rp-log-hand">
                  {e.hand.map((k, j) => (
                    <TileView key={j} kind={k} className="tile-xs" />
                  ))}
                </div>
                {e.lines.map((l, j) => (
                  <div key={j} className="rp-log-line">
                    {l}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {list.length > limit ? (
            <button className="btn rp-log-more" onClick={() => setLimit(limit + 30)}>
              もっと見る（残り{list.length - limit}件）
            </button>
          ) : null}
          <p className="rp-note">対局中の心の声（テレパシー）と同じ内容です。行動は実際の打牌と一致しています。対局中には表示しません。</p>
        </>
      )}
    </section>
  )
}

function Detail({ report }: { report: GameReport }) {
  const kifu = useMemo(() => loadKifu(report.id), [report.id])
  const [kf, setKf] = useState<KifuTarget | null | undefined>(undefined)
  return (
    <KifuCtx.Provider value={kifu ? (t) => setKf(t) : null}>
      {kifu ? (
        <button className="btn rp-kifu-btn" onClick={() => setKf(null)} data-testid="rp-kifu-open">
          📜 牌譜を見る（全員の手牌を1手ずつ再生）
        </button>
      ) : null}
      <DetailBody report={report} />
      {kifu && kf !== undefined ? <KifuViewer kifu={kifu} report={report} target={kf ?? undefined} onClose={() => setKf(undefined)} /> : null}
    </KifuCtx.Provider>
  )
}

function DetailBody({ report }: { report: GameReport }) {
  const s = summarize(report)
  const cats = categoryScores(report)
  const scenes = extractScenes(report)
  const hasMeta = report.rounds.some((r) => r.events !== undefined || r.decisions.some((d) => d.m))
  if (s.total === 0) return <div className="rp-empty">この対局には、分析できる打牌がありませんでした。</div>
  return (
    <div className="rp-detail">
      <div className="rp-hero">
        <div className={`rp-grade grade-${s.grade}`}>
          <span className="rp-grade-letter">{s.grade}</span>
          <span className="rp-grade-label">総合評価</span>
        </div>
        <div className="rp-metrics">
          <div className="rp-metric">
            <b>{s.score}</b>
            <span>AIスコア</span>
          </div>
          <div className="rp-metric">
            <b>{s.matchRate}%</b>
            <span>AI一致率</span>
          </div>
          <div className="rp-metric">
            <b>{s.total}</b>
            <span>打牌数</span>
          </div>
          {report.rank ? (
            <div className="rp-metric">
              <b>{report.rank}位</b>
              <span>最終順位</span>
            </div>
          ) : null}
        </div>
        <div className="rp-counts">
          {(['best', 'good', 'soso', 'bad'] as const).map((k) => (
            <span key={k} className={`vbadge v-${k}`}>
              {VERDICT_JP[k]} {s.counts[k]}
            </span>
          ))}
        </div>
      </div>

      <section className="rp-card">
        <h3>AIからのアドバイス</h3>
        <ul className="rp-advice">
          {s.advice.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      </section>

      {hasMeta ? (
        <section className="rp-card" data-testid="rp-cats">
          <h3>項目別の評価</h3>
          <div className="rp-cats">
            {cats.map((c) => (
              <CategoryRow key={c.cat} c={c} />
            ))}
          </div>
          <p className="rp-note">各項目をタップすると根拠が出ます。着順以外は、打牌・鳴き・リーチの時点で見えていた情報だけで評価しています（放銃や和了の結果では減点しません）。対象の判断が3回未満の項目は「－」です。</p>
        </section>
      ) : null}

      {scenes.length > 0 ? (
        <section className="rp-card" data-testid="rp-scenes">
          <h3>重要局面</h3>
          <div className="rp-mistakes">
            {scenes.map((sc, i) => (
              <SceneItem key={i} sc={sc} />
            ))}
          </div>
        </section>
      ) : null}

      {s.mistakes.length > 0 ? (
        <section className="rp-card">
          <h3>見直したい打牌</h3>
          <div className="rp-mistakes">
            {s.mistakes.map((m, i) => (
              <MistakeItem key={i} m={m} />
            ))}
          </div>
        </section>
      ) : null}

      <CpuLogSection reportId={report.id} />

      <section className="rp-card">
        <h3>局ごとの一致率</h3>
        <div className="rp-rounds">
          {s.rounds.map((r, i) => (
            <div key={i} className="rp-round">
              <span className="rp-round-label">{r.label}</span>
              <span className="rp-bar" aria-label={`一致率 ${r.matchRate}%`}>
                <span className="rp-bar-fill" style={{ width: `${r.matchRate}%` }} />
              </span>
              <span className="rp-round-rate">{r.matchRate}%</span>
              <span className="rp-round-bad">{r.bad > 0 ? `要注意 ${r.bad}` : ''}</span>
              <span className={`rp-round-delta ${r.delta > 0 ? 'plus' : r.delta < 0 ? 'minus' : ''}`}>{signed(r.delta)}</span>
            </div>
          ))}
        </div>
      </section>

      <p className="rp-note">
        ※「AI」はこのアプリの打ち筋サポート（牌効率と安全度の評価）です。一致率は、あなたの打牌が「最善」と判定された割合です。鳴きの判断や、リーチ後のツモ切りは含みません（鳴きは「項目別の評価」と「重要局面」で見られます）。
      </p>
    </div>
  )
}

export function ReportScreen({ reports, initialId, onBack }: Props) {
  const [id, setId] = useState<string | null>(initialId ?? null)
  const current = id ? reports.find((r) => r.id === id) ?? null : null
  const kifuSet = useMemo(() => kifuIds(), [reports])

  return (
    <div className="page report">
      <div className="page-head">
        <button className="icon-btn" onClick={current && !initialId ? () => setId(null) : onBack} aria-label="もどる">
          ←
        </button>
        <h2>{current ? `AI分析レポート（${fmtDate(current.date)}）` : 'AI分析レポート'}</h2>
      </div>
      {current ? (
        <Detail report={current} />
      ) : reports.length === 0 ? (
        <div className="rp-empty">
          まだレポートがありません。対局を最後（終局）まで遊ぶと、あなたの打牌をAIの推奨と比べた分析がここに残ります。
        </div>
      ) : (
        <div className="rp-list">
          {reports.map((r) => {
            const s = summarize(r)
            const hasKifu = kifuSet.has(r.id)
            return (
              <button key={r.id} className="rp-list-item" onClick={() => setId(r.id)}>
                <span className="rp-list-date">{fmtDate(r.date)}</span>
                <span className={`rp-list-grade grade-${s.grade}`}>{s.total > 0 ? s.grade : '－'}</span>
                <span className="rp-list-score">{s.total > 0 ? `スコア ${s.score}` : '分析なし'}</span>
                <span className="rp-list-sub">{s.total > 0 ? `一致率 ${s.matchRate}%・${s.total}打` : ''}</span>
                <span className="rp-list-rank">{hasKifu ? '📜 ' : ''}{r.rank ? `${r.rank}位` : ''}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
