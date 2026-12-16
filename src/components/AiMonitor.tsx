import { useMemo } from 'react'
import type { GameState } from '../engine/game'
import { buildMonitor, kindName, MODEL_DISCLAIMER } from '../learn/aiMonitor'
import { TileView } from './Tile'

/** AI思考モニター：あなたの局面を、CPU と同じ評価エンジンがどう見ているか */
export function AiMonitor({ s, ver }: { s: GameState; ver: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const m = useMemo(() => buildMonitor(s), [ver, s])
  if (!m) {
    return <div className="ai-mon ai-mon-wait">あなたの手番になると、AIの評価を表示します。（相手の手牌やCPUの考えは表示しません）</div>
  }
  return (
    <div className="ai-mon">
      <div className="ai-row ai-summary">
        <span className={`ai-strategy st-${m.strategy}`}>{m.strategy}</span>
        <span>{m.shanten <= 0 ? 'テンパイ' : `${m.shanten}シャンテン`}</span>
        <span>和了れたときの打点 約{m.handValue.toLocaleString()}点{(m.candidates[0]?.shanten ?? 0) >= 2 ? '（手が遠いので目安）' : ''}</span>
      </div>
      <p className="ai-why">{m.why.join(' ')}</p>
      <div className="ai-bars">
        <div><span>攻撃評価</span><i><b style={{ width: `${Math.min(100, m.attack / 40)}%` }} /></i></div>
        <div><span>守備の負担</span><i><b className="def" style={{ width: `${Math.min(100, m.defense / 20)}%` }} /></i></div>
      </div>
      <h4>推奨打牌</h4>
      <ol className="ai-cands">
        {m.candidates.map((c) => (
          <li key={c.kind} className={c.rank === 1 ? 'best' : ''}>
            <TileView kind={c.kind} className="ai-tile" />
            <div className="ai-cand-body">
              <div className="ai-cand-head">
                <b>{c.rank}. {kindName(c.kind)}切り</b>
                {c.tie ? <em>最善とほぼ同じ</em> : null}
                <span className="ai-score">{c.score}</span>
              </div>
              <div className="ai-cand-meta">
                {c.shanten <= 0 ? 'テンパイ' : `${c.shanten}シャンテン`}・有効牌{c.ukeireKinds}種{c.ukeire}枚{c.shape ? `・${c.shape}` : ''}・約{c.points.toLocaleString()}点・安全度：{c.safety}
              </div>
              <div className="ai-cand-why">{c.reason}{c.safetyWhy && c.safety !== '—' ? `。${c.safetyWhy}` : ''}</div>
            </div>
          </li>
        ))}
      </ol>
      <h4>相手の脅威（公開情報から推定）</h4>
      <ul className="ai-threats">
        {m.threats.map((t) => (
          <li key={t.seat}>
            <b className={`lv lv-${t.level}`}>{t.level}</b>
            <span className="nm">{t.name}{t.riichi ? '（リーチ）' : ''}</span>
            <small>{[...t.reasons, ...t.yakuHints].slice(0, 3).join('・') || '目立った動きなし'}</small>
          </li>
        ))}
      </ul>
      {m.cautions.length ? (
        <div className="ai-cautions">{m.cautions.map((c) => <p key={c}>⚠ {c}</p>)}</div>
      ) : null}
      <h4>雀風別の推奨打牌</h4>
      <ul className="ai-models">
        {m.models.map((x) => (
          <li key={x.id}>
            <span className="nm">{x.name}</span>
            <b>{kindName(x.kind)}切り</b>
            <small>{x.leaning}</small>
          </li>
        ))}
      </ul>
      <p className="ai-note">{MODEL_DISCLAIMER} 評価値は比べるための目安で、確率ではありません。</p>
    </div>
  )
}
