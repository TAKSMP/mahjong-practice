// AI分析レポート画面（対局後の振り返り）

import { useState } from 'react'
import { TileView } from '../components/Tile'
import { kindLabel } from '../engine/tiles'
import { summarize, VERDICT_JP, type GameReport, type Mistake } from '../report/report'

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

function MistakeItem({ m }: { m: Mistake }) {
  const d = m.decision
  return (
    <div className="rp-mistake">
      <div className="rp-mistake-head">
        <span className={`vbadge v-${d.verdict}`}>{VERDICT_JP[d.verdict]}</span>
        <span className="rp-where">
          {m.roundLabel} {m.turn}打目
        </span>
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

function Detail({ report }: { report: GameReport }) {
  const s = summarize(report)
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
        ※「AI」はこのアプリの打ち筋サポート（牌効率と安全度の評価）です。一致率は、あなたの打牌が「最善」と判定された割合です。鳴きの判断や、リーチ後のツモ切りは含みません。
      </p>
    </div>
  )
}

export function ReportScreen({ reports, initialId, onBack }: Props) {
  const [id, setId] = useState<string | null>(initialId ?? null)
  const current = id ? reports.find((r) => r.id === id) ?? null : null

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
            return (
              <button key={r.id} className="rp-list-item" onClick={() => setId(r.id)}>
                <span className="rp-list-date">{fmtDate(r.date)}</span>
                <span className={`rp-list-grade grade-${s.grade}`}>{s.total > 0 ? s.grade : '－'}</span>
                <span className="rp-list-score">{s.total > 0 ? `スコア ${s.score}` : '分析なし'}</span>
                <span className="rp-list-sub">{s.total > 0 ? `一致率 ${s.matchRate}%・${s.total}打` : ''}</span>
                <span className="rp-list-rank">{r.rank ? `${r.rank}位` : ''}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
