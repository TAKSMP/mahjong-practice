// 第1段階の確認用：サポート欄に「今の局面に該当する学習パターン」を一覧で出す（第2段階でポップアップにする）
import { useMemo } from 'react'
import type { GameState } from '../engine/game'
import { runCoach } from '../coach/engine'
import type { Basis } from '../coach/types'

const BASIS: Record<Basis, string> = { rule: 'ルール', calc: '計算', heuristic: '経験則' }

export function CoachList({ s, ver }: { s: GameState; ver: number }) {
  const matches = useMemo(() => {
    if (s.phase.type === 'roundEnd' || s.phase.type === 'gameEnd') return []
    try {
      return runCoach(s, 'manual').filter((m) => m.importance > 0)
    } catch {
      return []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver])
  if (matches.length === 0) return null
  return (
    <section className="coach-list" aria-label="学習パターン">
      <div className="coach-list-head">📘 学習パターン（今の局面）</div>
      {matches.map((m, i) => (
        <details key={`${m.ruleId}-${i}`} className="coach-item" open={i === 0}>
          <summary>
            <span className="coach-cat">{m.category}</span>
            <b>{m.title}</b>
          </summary>
          <p className={`coach-line b-${m.reason.basis}`}><i>{BASIS[m.reason.basis]}</i>{m.reason.text}</p>
          {m.explain.map((l, j) => (
            <p key={j} className={`coach-line b-${l.basis}`}><i>{BASIS[l.basis]}</i>{l.text}</p>
          ))}
          {m.recommend ? <p className={`coach-line coach-rec b-${m.recommend.basis}`}><i>{BASIS[m.recommend.basis]}</i>{m.recommend.text}</p> : null}
          {(m.why ?? []).map((l, j) => <p key={`w${j}`} className={`coach-line b-${l.basis}`}><i>{BASIS[l.basis]}</i>{l.text}</p>)}
          {(m.compare ?? []).map((l, j) => <p key={`c${j}`} className={`coach-line coach-cmp b-${l.basis}`}><i>{BASIS[l.basis]}</i>{l.text}</p>)}
          {(m.numbers ?? []).map((l, j) => <p key={`n${j}`} className={`coach-line b-${l.basis}`}><i>{BASIS[l.basis]}</i>{l.text}</p>)}
          {(m.caution ?? []).map((l, j) => <p key={`x${j}`} className={`coach-line coach-caution b-${l.basis}`}><i>{BASIS[l.basis]}</i>{l.text}</p>)}
        </details>
      ))}
    </section>
  )
}
