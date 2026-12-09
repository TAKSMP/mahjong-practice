// 学習ポップアップ（仕様書 3.）。手牌・河を隠さないよう、画面右上の小さなカードで出す。
import { useState } from 'react'
import { catalogById } from '../coach/catalog'
import type { Basis, CoachLine, CoachMatch } from '../coach/types'

const BASIS: Record<Basis, string> = { rule: 'ルール', calc: '計算', heuristic: '経験則' }

function Line({ l, cls = '' }: { l: CoachLine; cls?: string }) {
  return (
    <p className={`cp-line b-${l.basis} ${cls}`}>
      <i>{BASIS[l.basis]}</i>
      {l.text}
    </p>
  )
}

export function CoachPopup({
  matches,
  onClose,
  onMute,
  onPage,
  manual,
  atEnd,
}: {
  matches: CoachMatch[]
  onClose: () => void
  onMute: (m: CoachMatch) => void
  /** 表示中のページ（強調表示を切り替えるため） */
  onPage: (i: number) => void
  /** 学習ボタンから開いたとき */
  manual?: boolean
  /** 局の結果画面の上に出すとき（左下に寄せて、和了画面の点数を隠さない） */
  atEnd?: boolean
}) {
  const [page, setPage] = useState(0)
  const [detail, setDetail] = useState(false)
  const m = matches[Math.min(page, matches.length - 1)]
  if (!m) return null
  const go = (i: number) => {
    setPage(i)
    setDetail(false)
    onPage(i)
  }
  const warn = m.importance >= 5 || m.assess === 'mistake'
  const pattern = m.catalogIds.map((id) => catalogById.get(id)).filter(Boolean)
  return (
    <div className={`coach-popup ${warn ? 'cp-warn' : ''} ${detail ? 'cp-open' : ''} ${atEnd ? 'cp-end' : ''}`} role="dialog" aria-label="学習ポップアップ" data-keys={matches.map((x) => x.dedupeKey).join('|')}>
      <div className="cp-head">
        <span className="cp-cat">{m.category}</span>
        <b className="cp-title">{warn ? '⚠ ' : '📘 '}{m.title}</b>
        {matches.length > 1 ? (
          <span className="cp-pager">
            <button onClick={() => go((page + matches.length - 1) % matches.length)} aria-label="前の解説">‹</button>
            {page + 1}/{matches.length}
            <button onClick={() => go((page + 1) % matches.length)} aria-label="次の解説">›</button>
          </span>
        ) : null}
        <button className="cp-x" onClick={onClose} aria-label="閉じる">×</button>
      </div>
      <div className="cp-body">
        <Line l={m.reason} cls="cp-reason" />
        {m.recommend ? <Line l={m.recommend} cls="cp-rec" /> : null}
        {(detail ? m.explain : m.explain.slice(0, 2)).map((l, i) => <Line key={`e${i}`} l={l} />)}
        {detail ? (
          <>
            {(m.why ?? []).length ? <div className="cp-sec">推奨する理由</div> : null}
            {(m.why ?? []).map((l, i) => <Line key={`w${i}`} l={l} />)}
            {(m.compare ?? []).length ? <div className="cp-sec">ほかの選択肢との比較</div> : null}
            {(m.compare ?? []).map((l, i) => <Line key={`c${i}`} l={l} cls="cp-cmp" />)}
            {(m.numbers ?? []).length ? <div className="cp-sec">受け入れ・打点</div> : null}
            {(m.numbers ?? []).map((l, i) => <Line key={`n${i}`} l={l} />)}
            {(m.caution ?? []).length ? <div className="cp-sec">注意点・例外</div> : null}
            {(m.caution ?? []).map((l, i) => <Line key={`x${i}`} l={l} cls="cp-caution" />)}
            {pattern.length ? <div className="cp-sec">学習パターン</div> : null}
            {pattern.map((p) => (
              <p key={p!.id} className="cp-pattern">
                <code>{p!.id}</code> {p!.event}｜{p!.text}
              </p>
            ))}
          </>
        ) : null}
      </div>
      <div className="cp-foot">
        <button onClick={() => setDetail((d) => !d)}>{detail ? '簡単に表示' : '詳細解説'}</button>
        {!manual ? <button onClick={() => onMute(m)}>今後この解説を表示しない</button> : null}
        <button className="cp-close" onClick={onClose}>閉じる</button>
      </div>
    </div>
  )
}
