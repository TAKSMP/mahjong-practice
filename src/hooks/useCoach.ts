// 対局の出来事を見て学習コーチを動かすフック。
// 判定は coach/ のルールエンジン（見える情報だけ）。ここは「いつ判定するか」と表示・記録の管理だけ。

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { runCoach } from '../coach/engine'
import { markShown, newSchedulerState, pick, type CoachPrefs } from '../coach/scheduler'
import { loadCoachStore, recordMatches, saveCoachStore, type CoachStore, type MistakeRecord } from '../coach/store'
import type { CoachMatch, CoachTiming, Highlight } from '../coach/types'
import { buildView } from '../coach/view'
import { discardOptions } from '../coach/hand'
import { roundLabel, type GameState } from '../engine/game'
import { addReview, toReviewEntry, worthReview } from '../coach/review'
import { kindOf, type Tile } from '../engine/tiles'
import type { AppSettings } from '../settings'

interface Snap {
  roundNo: number
  discardSeq: number
  eventSeq: number
  dora: number
  phase: string
  myAction: boolean
  myResponse: boolean
  dealing: boolean
}

/** 打つ前のヒント系のタイミング */
const BEFORE: CoachTiming[] = ['draw', 'select', 'callChance']
const AFTER: CoachTiming[] = ['discard']

export function useCoach(
  gameRef: MutableRefObject<GameState>,
  ver: number,
  settings: AppSettings,
  myAction: boolean,
  myResponse: boolean,
  selected: Tile | null,
  dealing: boolean,
) {
  // 和了・流局の解説を遅れて出すためのタイマー（局が変わったら取り消す）
  const endTimer = useRef<number | null>(null)
  const cancelEndTimer = () => {
    if (endTimer.current !== null) window.clearTimeout(endTimer.current)
    endTimer.current = null
  }
  useEffect(() => cancelEndTimer, [])
  const [popup, setPopup] = useState<{ matches: CoachMatch[]; manual: boolean; id: number } | null>(null)
  const [page, setPage] = useState(0)
  const store = useRef<CoachStore>(loadCoachStore())
  const sched = useRef(newSchedulerState())
  const prev = useRef<Snap | null>(null)
  const seq = useRef(0)
  // 対局ごとの復習の記録のまとまり（この画面を開いた時刻）
  const gameId = useRef(Date.now())
  const selectShownAt = useRef(-1)
  const prefs: CoachPrefs = { mode: settings.coachMode, offCategories: settings.coachOff, when: settings.coachWhen, freq: settings.coachFreq ?? 'normal' }
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const enabled = settings.coachEnabled !== false
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  // オフにしたら、出ているポップアップも消す
  useEffect(() => {
    if (!enabled) setPopup(null)
  }, [enabled])

  const show = useCallback((ms: CoachMatch[], manual = false) => {
    if (ms.length === 0) return
    setPopup((cur) => {
      if (cur && !manual && !cur.manual) {
        // 表示中に新しい解説が来たら、まとめて後ろに足す（重大なものは先頭へ）
        const keys = new Set(cur.matches.map((m) => m.dedupeKey))
        const add = ms.filter((m) => !keys.has(m.dedupeKey))
        const urgent = add.filter((m) => m.importance >= 5 || m.assess === 'mistake')
        const rest = add.filter((m) => !urgent.includes(m))
        return { ...cur, matches: [...urgent, ...cur.matches, ...rest].slice(0, 5) }
      }
      setPage(0)
      return { matches: ms, manual, id: ++seq.current }
    })
  }, [])

  /** 判定して、記録し、表示するものを選ぶ */
  const evaluate = useCallback(
    (timing: CoachTiming, extra: { tile?: Tile; handBefore?: Tile[] } = {}) => {
      if (!enabledRef.current) return
      const p = prefsRef.current
      let ms: CoachMatch[] = []
      try {
        ms = runCoach(gameRef.current, timing, extra)
      } catch {
        return
      }
      if (ms.length === 0) return
      const whenOk = p.when === 'both' || (p.when === 'before' ? !AFTER.includes(timing) : !BEFORE.includes(timing))
      let chosen = whenOk ? pick(ms, p, store.current, sched.current) : ms.filter((m) => m.importance >= 5 && p.mode !== 'normal' && p.mode !== 'review').slice(0, 1)
      // 牌を選ぶたびに出すとテンポが悪いので、選択時のヒントは1巡に1回まで
      if (timing === 'select') {
        if (selectShownAt.current === sched.current.clock) chosen = []
        else if (chosen.length) selectShownAt.current = sched.current.clock
      }
      markShown(sched.current, chosen)
      const shownKeys = new Set(chosen.map((m) => m.dedupeKey))
      store.current = recordMatches(store.current, ms, shownKeys)
      // 対局のあとの復習用に、要点を残す（表示したもの・ミス・復習モードでは重要度2以上）
      const label = roundLabel(gameRef.current)
      store.current = addReview(
        store.current,
        ms.filter((m) => worthReview(m, shownKeys.has(m.dedupeKey), p.mode === 'review')).map((m) => toReviewEntry(m, { game: gameId.current, roundLabel: label, timing, shown: shownKeys.has(m.dedupeKey) })),
      )
      // 誤答の局面は「何切る」の復習用に保存
      if (timing === 'discard' && extra.handBefore && extra.tile !== undefined) {
        const miss = ms.find((m) => m.assess === 'mistake')
        if (miss) {
          const v = buildView(gameRef.current)
          const vis = v.visibleOutside.slice()
          const k = kindOf(extra.tile)
          if (vis[k] > 0) vis[k]--
          const counts = new Array(34).fill(0)
          for (const t of extra.handBefore) counts[kindOf(t)]++
          const opts = discardOptions(counts, v.myMeldCount, vis, new Set(v.players[0].discards.slice(0, -1).map((d) => d.kind)), v.doraKinds)
          const rec: MistakeRecord = {
            id: `${Date.now()}-${k}`,
            date: Date.now(),
            ruleId: miss.ruleId,
            catalogIds: miss.catalogIds,
            title: miss.title,
            hand: extra.handBefore.map(kindOf),
            discard: k,
            best: opts.filter((o) => o.shanten === opts[0].shanten && o.acceptTotal === opts[0].acceptTotal).map((o) => o.kind),
            dora: v.doraIndicators,
            myDiscards: v.players[0].discards.slice(0, -1).map((d) => d.kind),
            visibleOutside: vis,
            meldCount: v.myMeldCount,
          }
          store.current = { ...store.current, mistakes: [rec, ...store.current.mistakes].slice(0, 50) }
        }
      }
      saveCoachStore(store.current)
      // 和了・流局の解説は、和了の演出が終わるころに出す
      if (timing === 'win' || timing === 'draw-game') {
        const round = gameRef.current.roundNo
        cancelEndTimer()
        endTimer.current = window.setTimeout(() => {
          endTimer.current = null
          const g = gameRef.current
          // 演出を飛ばして次の局へ進んでいたら出さない（前の局の解説が残らないように）
          if (g.roundNo === round && g.phase.type === 'roundEnd') show(chosen)
        }, 4200)
      }
      else show(chosen)
    },
    [gameRef, show],
  )

  // 出来事の検出（前回との違い）
  useEffect(() => {
    const s = gameRef.current
    const now: Snap = {
      roundNo: s.roundNo,
      discardSeq: s.discardSeq,
      eventSeq: s.eventSeq,
      dora: s.doraRevealed,
      phase: s.phase.type,
      myAction,
      myResponse,
      dealing,
    }
    const p = prev.current
    prev.current = now
    if (!p) return
    // 局の結果画面を離れたら（次の局へ・終局へ）、結果についての解説は閉じる
    if (now.roundNo !== p.roundNo || (p.phase === 'roundEnd' && now.phase !== 'roundEnd')) {
      cancelEndTimer()
      setPopup((c) => (c && !c.manual ? null : c))
    }
    if (p.dealing && !now.dealing) {
      evaluate('deal')
      if (buildView(s).allLast) evaluate('allLast')
      return
    }
    if (now.dealing) return
    if (now.dora > p.dora && now.roundNo === p.roundNo) evaluate('doraUp')
    if (now.eventSeq > p.eventSeq && s.event && s.event.seat !== 0) {
      if (s.event.kind === 'riichi') evaluate('otherRiichi')
      else if (s.event.kind === 'pon' || s.event.kind === 'chi' || s.event.kind === 'kan') evaluate('otherCall')
    }
    if (now.discardSeq > p.discardSeq) {
      let seat = 0
      let best = -1
      s.players.forEach((pl, i) => {
        const d = pl.discards[pl.discards.length - 1]
        if (d && d.seq > best) (best = d.seq), (seat = i)
      })
      if (seat !== 0) evaluate('otherDiscard')
    }
    if (now.myResponse && !p.myResponse) evaluate('callChance')
    if (now.myAction && !p.myAction && s.players[0].drawn !== null) evaluate('draw')
    if (now.phase !== p.phase) {
      if (now.phase === 'roundEnd') {
        evaluate(s.roundResult?.type === 'win' ? 'win' : 'draw-game')
        evaluate('roundEnd')
      } else if (now.phase === 'gameEnd') evaluate('gameEnd')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, myAction, myResponse, dealing])

  // 牌を選んだとき（打つ前のヒント）
  useEffect(() => {
    if (!myAction || selected === null) return
    evaluate('select', { tile: selected })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  /** 自分が打牌した直後に呼ぶ */
  const onDiscard = useCallback(
    (tile: Tile, handBefore: Tile[]) => {
      sched.current.clock++
      evaluate('discard', { tile, handBefore })
    },
    [evaluate],
  )

  /** 学習ボタン：今の局面の解説を任意に確認（表示制御を通さずすべて） */
  const openManual = useCallback(() => {
    if (!enabledRef.current) return
    let ms: CoachMatch[] = []
    try {
      ms = runCoach(gameRef.current, 'manual').filter((m) => m.importance > 0 && !m.silent)
    } catch {
      ms = []
    }
    if (ms.length === 0) {
      setPopup({ matches: [], manual: true, id: ++seq.current })
      return
    }
    setPage(0)
    setPopup({ matches: ms.slice(0, 8), manual: true, id: ++seq.current })
  }, [gameRef])

  const close = useCallback(() => {
    cancelEndTimer()
    setPopup(null)
  }, [])
  const mute = useCallback((m: CoachMatch) => {
    store.current = { ...store.current, muted: [...new Set([...store.current.muted, m.ruleId])] }
    saveCoachStore(store.current)
    setPopup((c) => {
      if (!c) return c
      const rest = c.matches.filter((x) => x.ruleId !== m.ruleId)
      return rest.length ? { ...c, matches: rest } : null
    })
    setPage(0)
  }, [])

  /** 押し引きのミスなど、ほかの解析で見つけた局面を「何切る」の再出題に追加する（学習サポートの設定に関係なく保存） */
  const addMistake = useCallback((rec: MistakeRecord) => {
    store.current = { ...store.current, mistakes: [rec, ...store.current.mistakes].slice(0, 50) }
    saveCoachStore(store.current)
  }, [])

  const current = popup?.matches[Math.min(page, (popup?.matches.length ?? 1) - 1)]
  const highlights: Highlight[] = enabled ? current?.highlights ?? [] : []
  const blocking = enabled && !!popup && popup.matches.length > 0 && settings.coachPause && !popup.manual
  return { popup: enabled ? popup : null, page, setPage, highlights, blocking, onDiscard, openManual, close, mute, store, addMistake }
}
