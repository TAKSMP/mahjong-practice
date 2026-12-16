// 学習記録（コーチ）：習得状況・パターン一覧・間違えた場面の再出題・対局の復習

import { CpuStatsTab } from './CpuStatsTab'
import { useMemo, useState } from 'react'
import { TileView } from '../components/Tile'
import { COACH_CATEGORIES } from '../coach/categories'
import { filterCatalog, gradeMistake, groupReviews, isCleared, MASTERY_JP, quizOrder, recordRetry, summarizeStore, type Mastery, type Retry } from '../coach/review'
import { loadCoachStore, saveCoachStore, type CoachStore, type MistakeRecord, type ReviewEntry } from '../coach/store'
import type { CoachCategory } from '../coach/types'
import { kindLabel } from '../engine/tiles'

export type CoachTab = 'status' | 'patterns' | 'quiz' | 'review' | 'cpustats'

interface Props {
  initialTab?: CoachTab
  onBack: () => void
}

const TABS: { id: CoachTab; label: string }[] = [
  { id: 'status', label: '習得状況' },
  { id: 'patterns', label: 'パターン一覧' },
  { id: 'quiz', label: '間違えた場面' },
  { id: 'review', label: '対局の復習' },
  { id: 'cpustats', label: 'CPU戦績' },
]
const BASIS_JP = { rule: 'ルール', calc: '計算', heuristic: '経験則' } as const
const fmtDate = (t: number) => {
  const d = new Date(t)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const LEVELS: Mastery[] = ['weak', 'learning', 'new', 'mastered']

// ---- 習得状況 ----
function StatusTab({ store, onPick }: { store: CoachStore; onPick: (c: CoachCategory) => void }) {
  const sum = useMemo(() => summarizeStore(store), [store])
  const seen = sum.total - sum.counts.new
  return (
    <div className="cs-status">
      <div className="cs-hero">
        <div className="cs-hero-main">
          <b data-testid="cs-mastered">{sum.counts.mastered}</b>
          <span>/ {sum.total} 習得</span>
        </div>
        <div className="cs-hero-sub">
          {LEVELS.map((l) => (
            <span key={l} className={`cs-badge lv-${l}`}>
              {MASTERY_JP[l]} {sum.counts[l]}
            </span>
          ))}
        </div>
        <div className="cs-note">出会った項目 {seen}／{sum.total}。習得は、5回以上出会い、ミス率が20%未満のものです。</div>
      </div>
      <div className="cs-cats">
        {sum.byCategory.map((c) => (
          <button key={c.category} className="cs-cat" onClick={() => onPick(c.category)} data-testid="cs-cat">
            <span className="cs-cat-name">{c.category}</span>
            <span className="cs-cat-bar" aria-label={`習得 ${c.counts.mastered}／${c.total}`}>
              {LEVELS.map((l) => (c.counts[l] ? <span key={l} className={`seg lv-${l}`} style={{ flexGrow: c.counts[l] }} /> : null))}
            </span>
            <span className="cs-cat-n">
              {c.counts.mastered}/{c.total}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ---- パターン一覧 ----
function PatternsTab({ store, category, setCategory }: { store: CoachStore; category: CoachCategory | ''; setCategory: (c: CoachCategory | '') => void }) {
  const [level, setLevel] = useState<Mastery | ''>('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const rows = useMemo(() => filterCatalog(store, { category, mastery: level, query }), [store, category, level, query])
  return (
    <div className="cs-patterns">
      <div className="cs-filters">
        <select value={category} onChange={(e) => setCategory(e.target.value as CoachCategory | '')} aria-label="カテゴリー">
          <option value="">すべてのカテゴリー</option>
          {COACH_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value as Mastery | '')} aria-label="習得状況">
          <option value="">すべての状況</option>
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {MASTERY_JP[l]}
            </option>
          ))}
        </select>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="語句・IDで検索" aria-label="検索" />
      </div>
      <div className="cs-count" data-testid="cs-count">
        {rows.length}件
      </div>
      <div className="cs-rows">
        {rows.map((r) => (
          <div key={r.id} className={`cs-row ${open === r.id ? 'open' : ''}`} data-testid="cs-row">
            <button className="cs-row-head" onClick={() => setOpen(open === r.id ? null : r.id)}>
              <span className={`cs-badge lv-${r.level}`}>{MASTERY_JP[r.level]}</span>
              <span className="cs-row-id">{r.id}</span>
              <span className="cs-row-text">{r.text}</span>
            </button>
            {open === r.id ? (
              <div className="cs-row-body">
                <div>
                  <span className={`cs-basis b-${r.basis}`}>{BASIS_JP[r.basis as keyof typeof BASIS_JP] ?? r.basis}</span> {r.category}・{r.event}
                </div>
                <div className="cs-row-stat">
                  出会った {r.stat?.seen ?? 0}回・表示 {r.stat?.shown ?? 0}回・良い判断 {r.stat?.good ?? 0}・ミス {r.stat?.mistake ?? 0}
                  {r.stat?.last ? `・最後 ${fmtDate(r.stat.last)}` : ''}
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

// ---- 間違えた場面の再出題 ----
function QuizTab({ store, onStore }: { store: CoachStore; onStore: (s: CoachStore) => void }) {
  const [current, setCurrent] = useState<string | null>(null)
  const [result, setResult] = useState<{ chosen: number; retry: Retry } | null>(null)
  const list = useMemo(() => quizOrder(store.mistakes), [store.mistakes])
  const rec = current ? store.mistakes.find((m) => m.id === current) ?? null : null
  if (!store.mistakes.length)
    return <div className="cs-empty">まだ、間違えた場面の記録がありません。対局中に、受け入れが明らかに少ない打牌や、リーチに対する押しすぎ・降りすぎをすると、ここに記録されて、あとで「何を切る？」の形で再出題できます。</div>
  if (rec) return <QuizPlay rec={rec} result={result} onPick={(k) => {
    if (result) return
    const retry = gradeMistake(rec, k)
    setResult({ chosen: k, retry })
    onStore(recordRetry(store, rec.id, retry.ok))
  }} onNext={() => {
    const next = list.find((m) => m.id !== rec.id && !isCleared(m))
    setResult(null)
    setCurrent(next ? next.id : null)
  }} onClose={() => { setResult(null); setCurrent(null) }} />
  const open = list.filter((m) => !isCleared(m))
  return (
    <div className="cs-quiz-list">
      <div className="cs-quiz-top">
        <button className="btn btn-main" disabled={!open.length} onClick={() => setCurrent(open[0]?.id ?? null)} data-testid="cs-quiz-start">
          ▶ 間違えた場面を出題（{open.length}問）
        </button>
        <span className="cs-note">2回以上正解すると「克服」になります。</span>
      </div>
      {list.map((m) => (
        <button key={m.id} className="cs-mist" onClick={() => setCurrent(m.id)}>
          <span className={`cs-badge ${isCleared(m) ? 'lv-mastered' : 'lv-weak'}`}>{isCleared(m) ? '克服' : '未克服'}</span>
          <span className="cs-mist-title">{m.mode === 'pushfold' ? '🛡 ' : ''}{m.title}</span>
          <span className="cs-mist-sub">
            {fmtDate(m.date)}・{m.retry ? `再出題 ○${m.retry.ok} ×${m.retry.ng}` : '未出題'}
          </span>
        </button>
      ))}
    </div>
  )
}

function QuizPlay({ rec, result, onPick, onNext, onClose }: { rec: MistakeRecord; result: { chosen: number; retry: Retry } | null; onPick: (k: number) => void; onNext: () => void; onClose: () => void }) {
  const hand = [...rec.hand].sort((a, b) => a - b)
  const uniq = hand.filter((k, i) => hand.indexOf(k) === i)
  const best = result?.retry.best ?? []
  return (
    <div className="cs-play" data-testid="cs-play">
      <div className="cs-play-head">
        <b>{rec.title}</b>
        <button className="link-btn" onClick={onClose}>
          一覧にもどる
        </button>
      </div>
      <div className="cs-play-info">
        ドラ表示牌：
        {rec.dora.map((k, i) => (
          <TileView key={i} kind={k} className="tile-xs" />
        ))}
        <span>　あなたの捨て牌：</span>
        {rec.myDiscards.map((k, i) => (
          <TileView key={i} kind={k} className="tile-xs" />
        ))}
      </div>
      {rec.mode === 'pushfold' && rec.pf ? (
        <div className="cs-pf-info" data-testid="cs-pf-info">
          {rec.pf.threats.map((th, i) => (
            <div key={i} className="cs-pf-threat">
              <b>
                {th.name}
                {th.dealer ? '（親）' : ''}がリーチ
              </b>
              <span className="cs-pf-river">
                {th.discards.map((k, j) => (
                  <span key={j} className={j === th.riichiAt ? 'cs-pf-rtile' : ''}>
                    <TileView kind={k} className="tile-xs" />
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="cs-play-q">{rec.mode === 'pushfold' ? 'リーチを受けています。押す？引く？ 何を切る？' : 'この手牌から、何を切る？'}</div>
      <div className="cs-play-hand">
        {hand.map((k, i) => {
          const picked = result && result.chosen === k && hand.indexOf(k) === i
          const isBest = result && best.some((o) => o.kind === k) && hand.indexOf(k) === i
          return (
            <button key={i} className={`cs-tile ${picked ? 'picked' : ''} ${isBest ? 'best' : ''}`} onClick={() => onPick(k)} disabled={!!result} data-kind={k} aria-label={kindLabel(k)}>
              <TileView kind={k} />
            </button>
          )
        })}
      </div>
      {result && rec.mode === 'pushfold' && rec.pf ? (
        <div className={`cs-feedback ${result.retry.ok ? 'ok' : 'ng'}`} data-testid="cs-feedback">
          <b>{result.retry.ok ? '正解' : 'もう一歩'}</b>
          <div>AIの方針：「{rec.pf.strategy}」</div>
          <div>{rec.pf.text}</div>
          <div>正解の候補：{rec.best.map((k) => kindLabel(k)).join('、')}</div>
          <table className="cs-pf-table">
            <tbody>
              {rec.pf.rows.map((r) => (
                <tr key={r.kind} className={`${rec.best.includes(r.kind) ? 'best' : ''} ${r.kind === result.chosen ? 'picked' : ''}`}>
                  <td>{kindLabel(r.kind)}</td>
                  <td>{r.shanten <= 0 ? 'テンパイ' : `${r.shanten}シャンテン`}</td>
                  <td>{r.danger}</td>
                  <td className="cs-pf-reason">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cs-note">危険度は、その局面で見えていた情報（河・リーチ宣言牌・見えている枚数）から計算しています。放銃したかどうかの結果では決めていません。</div>
          <div className="cs-play-actions">
            <button className="btn btn-main" onClick={onNext}>
              次の問題へ
            </button>
          </div>
        </div>
      ) : result ? (
        <div className={`cs-feedback ${result.retry.ok ? 'ok' : 'ng'}`} data-testid="cs-feedback">
          <b>{result.retry.ok ? '正解' : 'もう一歩'}</b>
          <div>
            あなたの選択：{kindLabel(result.chosen)}
            {result.retry.chosen ? `（${result.retry.chosen.shanten <= 0 ? 'テンパイ' : `${result.retry.chosen.shanten}シャンテン`}・受け入れ${result.retry.chosen.acceptTotal}枚）` : ''}
          </div>
          <div>
            最善の候補：
            {best.map((o) => `${kindLabel(o.kind)}（${o.shanten <= 0 ? 'テンパイ' : `${o.shanten}シャンテン`}・受け入れ${o.acceptTotal}枚）`).join('、')}
          </div>
          <div className="cs-note">受け入れ枚数は、その局面で見えていた牌をもとにした計算です。同じ評価の打牌は、どれも正解にしています。</div>
          <div className="cs-play-actions">
            <button className="btn btn-main" onClick={onNext}>
              次の問題へ
            </button>
          </div>
        </div>
      ) : (
        <div className="cs-note">{rec.meldCount ? `副露${rec.meldCount}組` : '門前'}。切る牌を選んでください（${uniq.length}種類）。</div>
      )}
    </div>
  )
}

// ---- 対局の復習 ----
function ReviewTab({ store }: { store: CoachStore }) {
  const games = useMemo(() => groupReviews(store.review), [store.review])
  const [mistakesOnly, setMistakesOnly] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  if (!games.length) return <div className="cs-empty">まだ復習の記録がありません。対局中に出た解説やミスが、ここに残ります。設定で「対局後復習」にすると、対局中はポップアップを出さず、終局後にまとめて確認できます。</div>
  return (
    <div className="cs-review">
      <label className="cs-check">
        <input type="checkbox" checked={mistakesOnly} onChange={(e) => setMistakesOnly(e.target.checked)} /> ミスの指摘だけを見る
      </label>
      {games.map((g) => (
        <section key={g.game} className="cs-game" data-testid="cs-game">
          <h3>
            {fmtDate(g.date)} の対局　<small>解説{g.total}件・ミス{g.mistakes}件</small>
          </h3>
          {g.rounds.map((r) => {
            const es = r.entries.filter((e) => !mistakesOnly || e.assess === 'mistake')
            if (!es.length) return null
            return (
              <div key={r.label} className="cs-round">
                <div className="cs-round-label">{r.label}</div>
                {es.map((e) => (
                  <ReviewItem key={e.id} e={e} open={openId === e.id} onToggle={() => setOpenId(openId === e.id ? null : e.id)} />
                ))}
              </div>
            )
          })}
        </section>
      ))}
      <p className="cs-note">結果ではなく、その時点で見えていた情報で評価しています。正しい判断でも、失点することはあります。</p>
    </div>
  )
}

function ReviewItem({ e, open, onToggle }: { e: ReviewEntry; open: boolean; onToggle: () => void }) {
  return (
    <div className={`cs-rv ${open ? 'open' : ''}`} data-testid="cs-rv">
      <button className="cs-rv-head" onClick={onToggle}>
        {e.assess === 'mistake' ? <span className="cs-badge lv-weak">ミス</span> : e.assess === 'good' ? <span className="cs-badge lv-mastered">良い</span> : null}
        <span className="cs-rv-cat">{e.category}</span>
        <span className="cs-rv-title">{e.title}</span>
      </button>
      {open ? (
        <div className="cs-rv-body">
          {e.lines.map((l, i) => (
            <p key={i}>
              <span className={`cs-basis b-${l.basis}`}>{BASIS_JP[l.basis as keyof typeof BASIS_JP] ?? l.basis}</span> {l.text}
            </p>
          ))}
          <div className="cs-note">{e.catalogIds.join('・')}</div>
        </div>
      ) : null}
    </div>
  )
}

export function CoachScreen({ initialTab = 'status', onBack }: Props) {
  const [tab, setTab] = useState<CoachTab>(initialTab)
  const [store, setStore] = useState<CoachStore>(loadCoachStore)
  const [category, setCategory] = useState<CoachCategory | ''>('')
  const [confirm, setConfirm] = useState(false)
  const update = (s: CoachStore) => {
    setStore(s)
    saveCoachStore(s)
  }
  return (
    <div className="page coach-screen">
      <div className="page-head">
        <button className="icon-btn" onClick={onBack} aria-label="もどる">
          ←
        </button>
        <h2>学習記録（コーチ）</h2>
      </div>
      <div className="cs-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`cs-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)} data-tab={t.id}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'status' ? (
        <StatusTab
          store={store}
          onPick={(c) => {
            setCategory(c)
            setTab('patterns')
          }}
        />
      ) : null}
      {tab === 'patterns' ? <PatternsTab store={store} category={category} setCategory={setCategory} /> : null}
      {tab === 'quiz' ? <QuizTab store={store} onStore={update} /> : null}
      {tab === 'review' ? <ReviewTab store={store} /> : null}
      {tab === 'cpustats' ? <CpuStatsTab /> : null}
      <div className="cs-foot">
        {confirm ? (
          <>
            学習記録をすべて消しますか？（設定の「非表示にした解説」は残ります）
            <button
              className="link-btn"
              onClick={() => {
                update({ ...store, stats: {}, mistakes: [], review: [] })
                setConfirm(false)
              }}
            >
              消す
            </button>
            <button className="link-btn" onClick={() => setConfirm(false)}>
              やめる
            </button>
          </>
        ) : (
          <button className="link-btn" onClick={() => setConfirm(true)}>
            学習記録をリセット
          </button>
        )}
      </div>
    </div>
  )
}
