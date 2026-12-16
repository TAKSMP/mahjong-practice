// 対局画面

import { setBgm } from '../bgm'
import { gameBgm } from '../bgmScene'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  beforeHints,
  callAdvice,
  discardFeedback,
  evalKey,
  kindsText,
  riichiPreview,
  shantenHelp,
  shantenText,
  type Feedback,
  type HintTag,
} from '../engine/advisor'
import { autoStep } from '../engine/controller'
import { cpuThink as ruleThink, type Thought } from '../engine/telepathy'
import { activeProviderId, decideTurn } from '../engine/aiProvider'
import type { CpuLevel } from '../engine/ai'

/** CPU の考え：ルールベースAIなら心の声つき。外部エンジンを使っているときは行動だけ（心の声は作れない） */
function cpuThink(s: GameState, seat: number, level: CpuLevel): Thought {
  if (activeProviderId() === 'rule') return ruleThink(s, seat, level)
  const d = decideTurn(s, seat, level)
  return { seat, action: d.action, lines: d.provider === 'rule' ? ruleThink(s, seat, level).lines : ['（外部AIの判断のため、心の声はありません）'] }
}
import { toLogEntry, type CpuLogEntry } from '../learn/cpuLog'
import { TelepathyBubble, tpJustDragged } from '../components/TelepathyBubble'
import { AiMonitor } from '../components/AiMonitor'
import { analyzeAllLast, analyzeCall, analyzeDiscard, type RoundEvent } from '../learn/replayAnalyzer'
import {
  applyTurnAction,
  canDiscard,
  cloneState,
  doraIndicators,
  getTurnOptions,
  nextRound,
  respond,
  type CallAction,
  type GameEvent,
  type GameState,
} from '../engine/game'
import { doraFromIndicator, kindLabel, kindOf, toCounts, type Tile } from '../engine/tiles'
import { waitingKinds } from '../engine/shanten'
import { MeldView, Table, isRedTile, setRedTiles } from '../components/Table'
import { useDealFlow, RoundFlow, FinalFlow } from '../components/RoundFlow'
import { CoachPopup } from '../components/CoachPopup'
import { useCoach } from '../hooks/useCoach'
import { visibleCounts, isDiscardFuriten, displayName, setKifuHook } from '../engine/game'
import { waitDetails } from '../engine/analysis'
import { TileName, TileView } from '../components/Tile'
import { GameEndOverlay, RoundResultOverlay } from '../components/ResultOverlay'
import { AimPanel } from '../components/AimPanel'
import { HandsPanel } from '../components/HandsPanel'
import { SafetyGuide, type GuideTerm } from '../components/SafetyGuide'
import type { Policy } from '../engine/analysis'
import { useGameSounds } from '../hooks/useGameSounds'
import { playSound } from '../sound'
import { saveGame, type AppSettings, type HintMode } from '../settings'
import { liveMark, loadLive, recordOp, resumeLive, rewindLive, saveLive, type LiveKifu } from '../learn/kifu'

interface Props {
  initial: GameState
  settings: AppSettings
  onSettingsChange: (s: AppSettings) => void
  onExit: () => void
  onNewGame: () => void
  onGameFinished: (s: GameState, cpuLog: CpuLogEntry[], kifu: LiveKifu) => void
  onRoundFinished: (s: GameState, feedback: Feedback[], events: RoundEvent[]) => void
  onOpenHelp: () => void
  onOpenReport: () => void
  onOpenCoach?: () => void
}

interface Snap {
  state: GameState
  feedbackLen: number
  eventsLen: number
  logLen: number
  kifu: { n: number; ops: number }
}

const SPEED = { slow: 1.7, normal: 1, fast: 0.45 }
const POLICIES: { v: Policy; label: string; desc: string }[] = [
  { v: 'auto', label: '自動', desc: 'リーチを受けたら守り、そうでなければ和了を目指す助言' },
  { v: 'attack', label: '攻め', desc: '相手のリーチがあっても、和了を最優先にする助言' },
  { v: 'defend', label: '守り', desc: '放銃しない事を最優先にする助言（和了は狙わない）' },
]
const TAG_MARK: Record<HintTag, string> = { best: '◎', good: '○', ok: '△', bad: '×', forbidden: '' }

const VERDICT_LABEL = { best: '最善', good: '良い', soso: 'もう一歩', bad: '要注意' } as const

export function GameScreen({ initial, settings, onSettingsChange, onExit, onNewGame, onGameFinished, onRoundFinished, onOpenHelp, onOpenReport, onOpenCoach }: Props) {
  const gameRef = useRef<GameState>(initial)
  // 牌譜：この対局の全操作を記録する（途中から開いたときは保存中の記録を引き継ぐ）
  const [kifu] = useState<LiveKifu>(() => resumeLive(initial, loadLive()))
  useEffect(() => {
    setKifuHook((st, op) => {
      if (st === gameRef.current) recordOp(kifu, st, op)
    })
    return () => setKifuHook(null)
  }, [kifu])
  const persist = (st: GameState | null) => {
    saveGame(st)
    saveLive(st ? kifu : null)
  }
  const [ver, setVer] = useState(0)
  const bump = useCallback(() => setVer((v) => v + 1), [])
  const [selected, setSelected] = useState<Tile | null>(null)
  const [riichiMode, setRiichiMode] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [roundFeedback, setRoundFeedback] = useState<Feedback[]>([])
  // 牌譜検討用：この局の鳴きの判断・オーラスの条件
  const roundEvents = useRef<{ round: number; list: RoundEvent[] }>({ round: -1, list: [] })
  const drillRound = useRef(-1)
  // CPU の思考ログ（終局後のレポートでだけ見せる。対局中は表示しない）
  const cpuLog = useRef<CpuLogEntry[]>([])
  const logThought = (st: GameState, th: Thought) => {
    try {
      cpuLog.current.push(toLogEntry(st, th))
    } catch {
      /* 記録できなくても対局は続ける */
    }
  }
  const [undo, setUndo] = useState<Snap[]>([])
  const [menu, setMenu] = useState(false)
  // Preserve the current game when the device is rotated; pause CPU progression in portrait.
  const [wideLandscape, setWideLandscape] = useState(() => window.matchMedia('(orientation: landscape)').matches)
  useEffect(() => {
    const media = window.matchMedia('(orientation: landscape)')
    const sync = () => setWideLandscape(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const [chiPick, setChiPick] = useState<Tile[][] | null>(null)
  const [kanPick, setKanPick] = useState(false)
  const [bubble, setBubble] = useState<GameEvent | null>(null)
  const [coachOpen, setCoachOpen] = useState(false)
  const [heldTile, setHeldTile] = useState<Tile | null>(null)
  const [waitOpen, setWaitOpen] = useState(false)
  // 「打った後」：打牌の評価をポップアップで出す（よい打牌は数秒で自動で閉じる）
  const [fbPopup, setFbPopup] = useState(false)
  useEffect(() => {
    if (!feedback) { setFbPopup(false); return }
    setFbPopup(true)
    const ms = feedback.verdict === 'best' ? 3200 : feedback.verdict === 'good' ? 4500 : 0
    if (!ms) return
    const id = window.setTimeout(() => setFbPopup(false), ms)
    return () => window.clearTimeout(id)
  }, [feedback])
  const coachTouch = useRef<{ x: number; y: number } | null>(null)
  const handPointer = useRef<{ tile: Tile; x: number; y: number } | null>(null)
  const suppressHandClick = useRef(false)
  const flight = useRef<{ tile: Tile; source: DOMRect; node: HTMLElement } | null>(null)
  // Animate a clone of the selected tile from its old position to the actual new discard.
  // The game engine still resolves the discard synchronously; animation cannot alter play.
  useLayoutEffect(() => {
    const f = flight.current
    if (!f) return
    flight.current = null
    const target = document.querySelector<HTMLElement>(`.game .river [data-discard-id="${f.tile}"]`)
    if (document.querySelector('.game.webgl-active')) return
    if (!target || !f.node.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const r = target.getBoundingClientRect()
    if (!r.width || !f.source.width) return
    const n = f.node
    n.classList.add('tile-flight')
    n.setAttribute('aria-hidden', 'true')
    n.style.setProperty('--tw', `${f.source.width}px`)
    Object.assign(n.style, { left: `${f.source.left}px`, top: `${f.source.top}px`, width: `${f.source.width}px`, height: `${f.source.height}px` })
    document.body.appendChild(n)
    target.style.visibility = 'hidden'
    const cleanup = () => { n.remove(); target.style.visibility = '' }
    const anim = n.animate([
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: `translate(${r.left - f.source.left}px, ${r.top - f.source.top}px) scale(${r.width / f.source.width}, ${r.height / f.source.height})`, opacity: 1 },
    ], { duration: 210, easing: 'cubic-bezier(.15,.65,.24,1)', fill: 'forwards' })
    anim.onfinish = cleanup
    anim.oncancel = cleanup
    return () => { anim.cancel(); cleanup() }
  }, [ver])
  const [guide, setGuide] = useState<GuideTerm | null>(null)
  // 卓の代わりに「狙える役」の一覧を出す
  const [aimView, setAimView] = useState(false)
  const [supportTab, setSupportTab] = useState<'hint' | 'ai'>('hint')
  // 結果画面を隠して、最後の卓（河）を見る
  const [hideResult, setHideResult] = useState(false)
  // 結果画面で再開した局は、成績を二重に数えない
  const reportedRound = useRef<number>(initial.phase.type === 'roundEnd' ? initial.roundNo : -1)
  const reportedGame = useRef(false)
  const s = gameRef.current
  const deal = useDealFlow(s, wideLandscape)
  setRedTiles(s.redTiles)
  const ph = s.phase
  const me = s.players[0]
  const hintMode = settings.hintMode

  const myAction = ph.type === 'action' && s.turn === 0
  const myResponse = ph.type === 'response' && ph.responses[0] === null && ph.options[0] !== null
  const bgmKey = gameBgm(s)
  useEffect(() => setBgm(bgmKey), [bgmKey])
  const coach = useCoach(gameRef, ver, settings, myAction, myResponse, selected, deal.active)
  const callOpts = ph.type === 'response' ? ph.options[0] : null

  // ---- 効果音 ----
  useGameSounds(gameRef, ver, myResponse, myAction)

  // ---- 吹き出し ----
  // 消すタイマーは再描画で取り消されないよう ref に持つ。
  // 続きから再開したときに、前回の「リーチ」などを出し直さない。
  const shownSeq = useRef(initial.eventSeq)
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const ev = gameRef.current.event
    if (!ev || ev.seq === shownSeq.current) return
    shownSeq.current = ev.seq
    setBubble(ev)
    if (bubbleTimer.current) clearTimeout(bubbleTimer.current)
    bubbleTimer.current = setTimeout(() => setBubble(null), 1100)
  }, [ver])
  useEffect(
    () => () => {
      if (bubbleTimer.current) clearTimeout(bubbleTimer.current)
    },
    [],
  )

  // 「打った後」の評価が表示されている間は、相手（CPU）を進めない（評価が消えたら再開）
  // 評価が出ているあいだは、場のどこをタップしても閉じる（×と同じ）。ボタンなど意味のある所は、そのまま働く
  const fbShown = fbPopup && !!feedback && hintMode === 'after'
  useEffect(() => {
    if (!fbShown) return
    const onTap = (e: Event) => {
      const t = e.target as Element | null
      if (!t || !t.closest) return
      if (t.closest('.fb-popup, button, a, input, select, textarea, label, [role="dialog"], .overlay')) return
      setFbPopup(false)
    }
    document.addEventListener('click', onTap, true)
    return () => document.removeEventListener('click', onTap, true)
  }, [fbShown])

  // ---- テレパシー：相手の手番は、タップで「ツモ → 心の声 → 打牌」と1手ずつ進める ----
  const telepathy = !!settings.telepathy
  const [thought, setThought] = useState<Thought | null>(null)
  const thoughtRef = useRef<Thought | null>(null)
  const tpPh = gameRef.current.phase
  const tpTurn = gameRef.current.turn
  const tpWaiting = telepathy && wideLandscape && !deal.active && tpTurn !== 0 && (tpPh.type === 'draw' || tpPh.type === 'action')
  useEffect(() => {
    if (!telepathy) { thoughtRef.current = null; setThought(null) }
  }, [telepathy])
  const tpAdvance = useCallback(() => {
    const st = gameRef.current
    const p = st.phase
    if (st.turn === 0) return
    if (p.type === 'draw') {
      thoughtRef.current = null
      setThought(null)
      autoStep(st, settings.cpuLevel, [0])
      bump()
    } else if (p.type === 'action') {
      const cur = thoughtRef.current
      if (cur && cur.seat === st.turn) {
        thoughtRef.current = null
        setThought(null)
        logThought(st, cur)
        applyTurnAction(st, cur.action)
        bump()
      } else {
        const th = cpuThink(st, st.turn, st.players[st.turn].cpu?.level ?? settings.cpuLevel)
        thoughtRef.current = th
        setThought(th)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.cpuLevel])
  const tpBlocked = menu || fbShown || !!coach.popup || coachOpen
  useEffect(() => {
    if (!tpWaiting || tpBlocked) return
    const onTap = (e: Event) => {
      const t = e.target as Element | null
      if (!t || !t.closest) return
      if (t.closest('button, a, input, select, textarea, label, [role="dialog"], .overlay, .fb-popup, .coach-popup')) return
      // 心の声のウインドウを動かした直後の指離しでは進めない
      if (Date.now() - tpJustDragged < 250) return
      tpAdvance()
    }
    document.addEventListener('click', onTap, true)
    return () => document.removeEventListener('click', onTap, true)
  }, [tpWaiting, tpBlocked, tpAdvance])

  const fbPhase = gameRef.current.phase.type
  const fbBlocking = fbPopup && !!feedback && hintMode === 'after' && !coachOpen && !coach.popup && fbPhase !== 'roundEnd' && fbPhase !== 'gameEnd'

  // ---- 自動進行 ----
  useEffect(() => {
    const st = gameRef.current
    const p = st.phase
    if (menu || !wideLandscape || deal.active || coach.blocking || fbBlocking) return
    // テレパシー中は、相手のツモ・打牌をタップで進める（自動では進めない）
    if (settings.telepathy && st.turn !== 0 && (p.type === 'draw' || p.type === 'action')) return
    if (p.type === 'roundEnd') {
      if (reportedRound.current !== st.roundNo) {
        reportedRound.current = st.roundNo
        onRoundFinished(st, roundFeedback, roundEvents.current.list)
        persist(st)
      }
      return
    }
    if (p.type === 'gameEnd') {
      if (!reportedGame.current) {
        reportedGame.current = true
        onGameFinished(st, cpuLog.current, kifu)
        persist(null)
      }
      return
    }
    const f = SPEED[settings.speed]
    if (p.type === 'action' && st.turn === 0) {
      persist(st)
      // リーチ中は自動でツモ切り（ツモ・暗槓ができるときは待つ）
      const pl = st.players[0]
      if (pl.riichi) {
        const opts = getTurnOptions(st, 0)
        if (!opts.tsumo && opts.ankan.length === 0) {
          const id = setTimeout(() => {
            applyTurnAction(st, { type: 'discard', tile: pl.drawn! })
            bump()
          }, 650 * f)
          return () => clearTimeout(id)
        }
      }
      return
    }
    if (p.type === 'response' && p.responses[0] === null && p.options[0]) {
      const o = p.options[0]
      if ((settings.autoPassCalls || st.players[0].riichi) && !o.ron) {
        const id = setTimeout(() => {
          respond(st, 0, { type: 'pass' })
          bump()
        }, 50)
        return () => clearTimeout(id)
      }
      persist(st)
      return
    }
    let delay = 80
    // 相手の「ツモ → 少し考える → 打牌」が目で追えるテンポにする（打牌・理牌のアニメーションを待つ）
    if (p.type === 'draw') delay = st.turn === 0 ? 260 : 300
    else if (p.type === 'action') delay = 820
    else if (p.type === 'response') delay = 320
    const id = setTimeout(() => {
      const ph2 = st.phase
      if (ph2.type === 'action' && st.turn !== 0) {
        // CPU の打牌：テレパシーと同じ考え（行動は cpuTurnAction と同じ）を記録してから実行する
        let th: Thought | null = null
        try {
          th = cpuThink(st, st.turn, st.players[st.turn].cpu?.level ?? settings.cpuLevel)
        } catch {
          th = null
        }
        if (th) {
          logThought(st, th)
          applyTurnAction(st, th.action)
        } else autoStep(st, settings.cpuLevel, [0])
      } else autoStep(st, settings.cpuLevel, [0])
      bump()
    }, delay * f)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, menu, wideLandscape, deal.active, coach.blocking, fbBlocking, settings.telepathy, settings.speed, settings.cpuLevel, settings.autoPassCalls])

  // 自分の手番が来たら選択をリセット
  useEffect(() => {
    if (!myAction) {
      setHeldTile(null)
      setSelected(null)
      setRiichiMode(false)
      setKanPick(false)
    }
  }, [myAction])

  const hints = useMemo(() => {
    if (!myAction || hintMode !== 'before') return null
    return beforeHints(s, 0, settings.policy)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, myAction, hintMode, settings.policy])

  // 「打った後」モードでも、牌効率ボタンをONにしたときは手牌の効率表示だけ出す
  const effHints = useMemo(() => {
    if (!myAction || hintMode !== 'after' || !settings.showEff) return null
    return beforeHints(s, 0, settings.policy)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, myAction, hintMode, settings.showEff, settings.policy])

  const turnOpts = useMemo(() => (myAction ? getTurnOptions(s, 0) : null), [ver, myAction]) // eslint-disable-line react-hooks/exhaustive-deps

  const advice = useMemo(() => {
    if (!myResponse || !callOpts || !settings.callAdvice || hintMode === 'off') return null
    return callAdvice(s, 0, callOpts, settings.policy)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, myResponse, settings.callAdvice, hintMode, settings.policy])

  const pushUndo = () => {
    // 更新関数の中で複製すると、React の実行タイミング次第で「操作後」の状態を保存してしまうため、ここで先に複製する
    const snap = { state: cloneState(gameRef.current), feedbackLen: roundFeedback.length, eventsLen: roundEvents.current.list.length, logLen: cpuLog.current.length, kifu: liveMark(kifu) }
    setUndo((u) => [...u.slice(-9), snap])
  }

  const doUndo = () => {
    const last = undo[undo.length - 1]
    if (!last) return
    gameRef.current = last.state
    setUndo(undo.slice(0, -1))
    setRoundFeedback((f) => f.slice(0, last.feedbackLen))
    roundEvents.current.list = roundEvents.current.list.slice(0, last.eventsLen)
    cpuLog.current = cpuLog.current.slice(0, last.logLen)
    rewindLive(kifu, last.kifu)
    setFeedback(null)
    setSelected(null)
    setRiichiMode(false)
    setMenu(false)
    playSound('undo')
    bump()
  }

  // 鳴き・ロンの確認が出たら、対象の牌（河）が見えるよう、必ず卓の表示に戻す
  useEffect(() => {
    if (myResponse) { setAimView(false); setCoachOpen(false) }
  }, [myResponse])

  // 局面が変わったら（次の局・終局・待った）、結果画面の「隠す」を解除する
  useEffect(() => {
    setHideResult(false)
  }, [ph.type, s.roundNo])

  // 牌譜検討用：この局の鳴きの判断・オーラスの条件（局の開始時に作り直す）
  useEffect(() => {
    const st = gameRef.current
    if (roundEvents.current.round === st.roundNo) return
    let al: RoundEvent | null = null
    try {
      al = analyzeAllLast(st)
    } catch {
      al = null
    }
    roundEvents.current = { round: st.roundNo, list: al ? [al] : [] }
  }, [s.roundNo]) // eslint-disable-line react-hooks/exhaustive-deps

  // 局が変わったら「待った」とこの局の評価をリセット
  const roundKey = s.roundNo
  const lastRoundKey = useRef(roundKey)
  useEffect(() => {
    if (lastRoundKey.current !== roundKey) {
      lastRoundKey.current = roundKey
      setUndo([])
      setRoundFeedback([])
      setFeedback(null)
    }
  }, [roundKey])

  const discard = (tile: Tile, riichi = false) => {
    const st = gameRef.current
    if (!canDiscard(st, 0, tile)) return
    pushUndo()
    let fb: Feedback | null = null
    // ヒントの設定に関係なく、AI分析レポートのために評価は記録する
    if (!st.players[0].riichi) {
      fb = discardFeedback(st, 0, tile, riichi, settings.policy)
      // 牌譜検討の記録（押し引き・リーチ判断・打点）。打牌した時点の情報だけで評価する
      let an: ReturnType<typeof analyzeDiscard> = null
      try {
        an = analyzeDiscard(st, tile, riichi, !!turnOpts?.riichiTiles.some((x) => kindOf(x) === kindOf(tile)))
      } catch {
        an = null
      }
      if (fb && an) fb = { ...fb, meta: an.meta }
      // 押し引きのミスは「何切る」の再出題に保存する
      // （同じ局で何度も押し続けた場合に問題が増えすぎないよう、1局1問まで）
      if (an?.drill && drillRound.current !== st.roundNo) {
        drillRound.current = st.roundNo
        coach.addMistake(an.drill)
      }
      const pfn = an?.note ?? null
      if (fb && pfn) {
        // 押しすぎ・降りすぎは、牌効率が良くても振り返りの対象にする（AI分析レポートの重要局面に残る）
        const worse = pfn.kind !== 'ok' && (fb.verdict === 'best' || fb.verdict === 'good')
        fb = { ...fb, verdict: worse ? 'soso' : fb.verdict, title: worse ? (pfn.kind === 'pushTooMuch' ? '押しすぎに注意' : '降りすぎかも') : fb.title, lines: [...fb.lines, pfn.text] }
      }
    }
    const source = document.querySelector<HTMLElement>(`.game [data-hand-id="${tile}"] .tile`)
    if (source) flight.current = { tile, source: source.getBoundingClientRect(), node: source.cloneNode(true) as HTMLElement }
    const handBefore = st.players[0].hand.slice()
    applyTurnAction(st, { type: 'discard', tile, riichi })
    coach.onDiscard(tile, handBefore)
    setSelected(null)
    setRiichiMode(false)
    if (fb) {
      setRoundFeedback((f) => [...f, fb!])
      setFeedback(hintMode === 'after' ? fb : null)
    }
    bump()
  }

  const onTileTap = (tile: Tile) => {
    if (!myAction) return
    const st = gameRef.current
    if (riichiMode) {
      if (turnOpts?.riichiTiles.some((t) => kindOf(t) === kindOf(tile))) {
        if (selected === tile) discard(tile, true)
        else {
          setSelected(tile)
          playSound('select')
        }
      } else playSound('deny')
      return
    }
    if (!canDiscard(st, 0, tile)) {
      setSelected(tile)
      playSound('deny')
      return
    }
    if (selected === tile) discard(tile)
    else {
      setSelected(tile)
      playSound('select')
    }
  }

  const doTurn = (a: Parameters<typeof applyTurnAction>[1]) => {
    pushUndo()
    applyTurnAction(gameRef.current, a)
    setKanPick(false)
    setSelected(null)
    bump()
  }

  const doRespond = (a: CallAction) => {
    const st = gameRef.current
    pushUndo()
    if (callOpts) {
      try {
        const ev = analyzeCall(st, callOpts, a, roundFeedback.length)
        if (ev) roundEvents.current.list = [...roundEvents.current.list, ev]
      } catch {
        /* 記録できなくても対局は続ける */
      }
    }
    if (advice && hintMode === 'after' && a.type !== 'ron') {
      const rec = advice.recommended
      const same = rec.type === a.type
      const fb: Feedback = {
        verdict: same ? 'best' : 'soso',
        title: same ? 'ナイス判断' : rec.type === 'pass' ? '鳴かない方がよかったかも' : '鳴いてもよかったかも',
        lines: advice.lines,
        chosenKind: ph.type === 'response' ? kindOf(ph.tile) : 0,
        bestKind: ph.type === 'response' ? kindOf(ph.tile) : 0,
      }
      setFeedback(fb)
    }
    respond(st, 0, a)
    setChiPick(null)
    bump()
  }

  const setHintMode = (m: HintMode) => onSettingsChange({ ...settings, hintMode: m })

  // ---- 手牌 ----
  // The engine has already dealt 13 tiles. Show their actual order from the wall until the last sorting step.
  const initialHand = deal.unsorted ? s.wall.slice(0, 52).filter((t) => me.hand.includes(t)) : me.hand
  const handTiles = initialHand.filter((t) => t !== me.drawn)
  // 理牌：配った順から並べ替えるとき、各牌を元の位置から新しい位置へ滑らせる（FLIP）
  const dealLefts = useRef<Map<string, number>>(new Map())
  const wasUnsorted = useRef(false)
  useLayoutEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.game .hand-area [data-hand-id]')]
    if (wasUnsorted.current && !deal.unsorted) {
      for (const el of els) {
        const old = dealLefts.current.get(el.dataset.handId!)
        if (old === undefined) continue
        const dx = old - el.getBoundingClientRect().left
        if (Math.abs(dx) > 1 && typeof el.animate === 'function') {
          el.animate([{ translate: `${dx}px -18%` }, { translate: '0 -18%', offset: 0.55 }, { translate: '0 0' }], { duration: 380, easing: 'ease-out' })
        }
      }
    }
    wasUnsorted.current = deal.unsorted
    if (deal.unsorted) dealLefts.current = new Map(els.map((el) => [el.dataset.handId!, el.getBoundingClientRect().left]))
  })

  const drawn = me.drawn !== null && me.hand.includes(me.drawn) ? me.drawn : null
  const selHint = hints && selected !== null ? hints.tiles.get(evalKey(s, selected)) : null
  const tileHints = hints ?? effHints
  const threatsExist = !!tileHints && tileHints.rec.threats.length > 0

  const renderHandTile = (t: Tile) => {
    const h = tileHints?.tiles.get(evalKey(s, t))
    const riichiOk = riichiMode && turnOpts?.riichiTiles.some((x) => kindOf(x) === kindOf(t))
    const disabled = myAction && (!canDiscard(s, 0, t) || (riichiMode && !riichiOk))
    const cls = ['hand-tile', selected === t ? 'selected' : '', disabled ? 'disabled' : '', riichiOk ? 'riichi-ok' : ''].join(' ')
    return (
      <div key={t} className={cls} data-hand-id={t} role="button" tabIndex={myAction && !disabled ? 0 : -1}
        aria-label={kindLabel(kindOf(t)) + (isRedTile(t) ? ' 赤牌' : '')}
        aria-pressed={selected === t} aria-disabled={!myAction || disabled}
        onPointerDown={(e) => {
          suppressHandClick.current = false
          if (myAction && !disabled) setHeldTile(t)
          handPointer.current = { tile: t, x: e.clientX, y: e.clientY }
          if (myAction && !disabled) e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const start = handPointer.current
          if (!start || start.tile !== t || !myAction || disabled) return
          const dx = e.clientX - start.x, dy = e.clientY - start.y
          if (Math.abs(dx) + Math.abs(dy) < 7) return
          e.currentTarget.classList.add('dragging')
          e.currentTarget.style.setProperty('--drag-x', `${dx}px`)
          e.currentTarget.style.setProperty('--drag-y', `${Math.min(0, dy)}px`)
        }}
        onPointerCancel={(e) => {
          setHeldTile(null)
          handPointer.current = null
          e.currentTarget.classList.remove('dragging')
          e.currentTarget.style.removeProperty('--drag-x')
          e.currentTarget.style.removeProperty('--drag-y')
        }}
        onPointerUp={(e) => {
          setHeldTile(null)
          const start = handPointer.current; handPointer.current = null
          const dragged = e.currentTarget.classList.contains('dragging')
          if (start && start.tile === t && !disabled && myAction && start.y - e.clientY > 24 && Math.abs(start.x - e.clientX) < 100) {
            suppressHandClick.current = true
            discard(t, riichiMode)
          } else if (dragged) suppressHandClick.current = true
          e.currentTarget.classList.remove('dragging')
          e.currentTarget.style.removeProperty('--drag-x')
          e.currentTarget.style.removeProperty('--drag-y')
        }}
        onClick={() => { if (suppressHandClick.current) { suppressHandClick.current = false; return } onTileTap(t) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTileTap(t) } }}>
        {h && h.tag !== 'forbidden' && settings.showEff ? (
          <div className={`hint-badge tag-${h.tag}`}>
            <span className="hint-mark">{TAG_MARK[h.tag]}</span>
            <span className="hint-num">{h.badge}</span>
          </div>
        ) : (
          <div className="hint-badge hint-empty" />
        )}
        <TileView kind={kindOf(t)} red={isRedTile(t)} />
        <div className={`danger-bar ${h && threatsExist ? `danger-${dangerClass(h.eval.danger.score)}` : ''}`} />
        {settings.showNames ? <TileName kind={kindOf(t)} className="hand-name" /> : null}
      </div>
    )
  }

  // ---- パネルの内容 ----
  const guideButton = (terms: GuideTerm[]) =>
    terms.length > 0 ? (
      <button className="guide-btn" onClick={() => setGuide(terms[0] === '現物' && terms.length > 1 ? terms[1] : terms[0])}>
        📖 {terms.join('・')}ってなに？（図で解説）
      </button>
    ) : null
  let panel: JSX.Element | null = null
  if (myResponse && callOpts) {
    panel = (
      <div className="panel panel-call">
        <div className="panel-head">
          {ph.type === 'response' ? (
            <>
              {s.players[ph.from].name}の
              <span className="call-tile">
                <TileView kind={kindOf(ph.tile)} red={isRedTile(ph.tile)} className="tile-xs" />
              </span>
              <b>{kindLabel(kindOf(ph.tile))}</b>
            </>
          ) : null}
          {callOpts.ron ? ' — ロンできます！' : ' を鳴けます'}
          <span className="call-where">（河の枠で囲まれた牌）</span>
        </div>
        {advice ? advice.lines.map((l, i) => <div key={i} className="panel-line">{l}</div>) : null}
      </div>
    )
  } else if (myAction && hintMode === 'before' && hints) {
    if (riichiMode) {
      panel = (
        <div className="panel">
          <div className="panel-head">リーチ：切る牌を選んでください</div>
          {selected !== null ? (
            <div className="panel-line">{kindLabel(kindOf(selected))}を切ってリーチ → {riichiPreview(s, 0, selected)}（もう一度タップで決定）</div>
          ) : (
            <div className="panel-line">光っている牌がリーチできる牌です。</div>
          )}
        </div>
      )
    } else if (selHint) {
      panel = (
        <div className="panel">
          <div className="panel-head">
            {kindLabel(selHint.eval.kind)}
            {selHint.eval.isRed ? '(赤)' : ''} を切ると… <span className={`tagchip tag-${selHint.tag}`}>{tagText(selHint.tag, selHint.rank)}</span>
          </div>
          <div className="panel-line">{selHint.summary}</div>
          {selHint.notes.map((n, i) => (
            <div key={i} className={`panel-line ${n.startsWith('⚠') ? 'warn' : 'note'} ${n.startsWith('・') ? 'reason' : ''}`}>
              {n}
            </div>
          ))}
          {guideButton(selHint.terms)}
          {selHint.tag !== 'forbidden' ? <div className="panel-tip">もう一度タップすると切ります</div> : null}
        </div>
      )
    } else {
      panel = (
        <div className="panel">
          <div className="panel-head">
            {settings.policy !== 'auto' ? <span className={`policy-chip policy-${settings.policy}`}>{settings.policy === 'defend' ? '守りの方針' : '攻めの方針'}</span> : null}
            今: {shantenText(hints.currentShanten)}
            <span className="panel-sub">（{hints.currentShanten >= 1 ? shantenHelp(hints.currentShanten) : hints.currentShanten === 0 ? '1枚切ればテンパイ' : '和了！'}）</span>
          </div>
          {hints.actionAdvice.map((l, i) => (
            <div key={i} className="panel-line good">
              {l}
            </div>
          ))}
          <div className="panel-line">
            <b>{hints.headline}</b>
          </div>
          {hints.detail.map((l, i) => (
            <div key={i} className={`panel-line ${l.startsWith('・') ? 'reason' : ''}`}>
              {l}
            </div>
          ))}
          {hints.rec.mode !== 'attack' ? guideButton(hints.rec.best.danger.terms) : null}
          <div className="panel-tip">牌をタップすると「切ったらどうなるか」が見られます。◎=おすすめ 数字=有効牌の残り枚数</div>
        </div>
      )
    }
  } else if (feedback && hintMode === 'after') {
    panel = (
      <div className={`panel panel-fb fb-${feedback.verdict}`}>
        <div className="panel-head">
          {feedback.title}
          <button className="mini-btn" onClick={() => setFeedback(null)}>
            ✕
          </button>
        </div>
        {feedback.lines.map((l, i) => (
          <div key={i} className={`panel-line ${l.startsWith('⚠') ? 'warn' : ''} ${l.startsWith('・') ? 'reason' : ''}`}>
            {l}
          </div>
        ))}
        {guideButton(feedback.terms ?? [])}
        {undo.length > 0 && feedback.verdict !== 'best' ? (
          <button className="mini-btn wide" onClick={doUndo}>
            ↩ 待った（打ち直して結果を比べる）
          </button>
        ) : null}
      </div>
    )
  } else if (myAction && hintMode === 'after') {
    const turn = turnOpts
    panel = (
      <div className="panel">
        <div className="panel-head">あなたの番です</div>
        {turn?.tsumo ? <div className="panel-line good">ツモ和了できます！</div> : null}
        {turn && turn.riichiTiles.length > 0 ? <div className="panel-line good">テンパイ！リーチできます</div> : null}
        <div className="panel-tip">切った後に、その一打の評価が出ます。</div>
      </div>
    )
  } else if (myAction && hintMode === 'off') {
    panel = null
  } else if (me.riichi && ph.type !== 'roundEnd') {
    panel = (
      <div className="panel">
        <div className="panel-head">リーチ中</div>
        <div className="panel-line">待ち: {kindsText(waitsOf(s))}</div>
      </div>
    )
  }

  // ---- ボタン ----
  const buttons: JSX.Element[] = []
  if (myAction && turnOpts) {
    if (turnOpts.tsumo) buttons.push(<button key="tsumo" className="act act-win" onClick={() => doTurn({ type: 'tsumo' })}>ツモ</button>)
    if (turnOpts.riichiTiles.length > 0)
      buttons.push(
        <button key="riichi" className={`act act-riichi ${riichiMode ? 'on' : ''}`} onClick={() => { setRiichiMode(!riichiMode); setSelected(null) }}>
          {riichiMode ? 'リーチ取消' : 'リーチ'}
        </button>,
      )
    if (turnOpts.ankan.length + turnOpts.kakan.length > 0)
      buttons.push(<button key="kan" className="act" onClick={() => setKanPick(!kanPick)}>カン</button>)
    if (turnOpts.kyuushu) buttons.push(<button key="kyuushu" className="act" onClick={() => doTurn({ type: 'kyuushu' })}>九種九牌</button>)
  }
  if (myResponse && callOpts) {
    const rec = advice?.recommended.type
    if (callOpts.ron) buttons.push(<button key="ron" className="act act-win" onClick={() => doRespond({ type: 'ron' })}>ロン</button>)
    if (callOpts.pon.length > 0) {
      const v = callOpts.pon.find((x) => x.some(isRedTile)) ?? callOpts.pon[0]
      buttons.push(<button key="pon" className={`act ${rec === 'pon' ? 'rec' : ''}`} onClick={() => doRespond({ type: 'pon', tiles: v })}>ポン</button>)
    }
    if (callOpts.chi.length > 0)
      buttons.push(
        <button key="chi" className={`act ${rec === 'chi' ? 'rec' : ''}`} onClick={() => (callOpts.chi.length === 1 ? doRespond({ type: 'chi', tiles: callOpts.chi[0] }) : setChiPick(callOpts.chi))}>
          チー
        </button>,
      )
    if (callOpts.minkan) buttons.push(<button key="kan" className="act" onClick={() => doRespond({ type: 'minkan' })}>カン</button>)
    buttons.push(<button key="pass" className={`act act-pass ${rec === 'pass' ? 'rec' : ''}`} onClick={() => doRespond({ type: 'pass' })}>スキップ</button>)
  }

  const dora = doraIndicators(s)
  const doraKinds = dora.map(t => doraFromIndicator(kindOf(t)))
  const matchTile = heldTile ?? selected
  const matchKind = myAction && matchTile !== null ? kindOf(matchTile) : ''
  // 選んだ（つかんだ）牌を切るとテンパイになるなら、その待ちを手牌の上に出す（リーチ宣言中はリーチできる牌だけ）
  const waitCandidate = myAction && matchTile !== null && !me.riichi && (!riichiMode || turnOpts?.riichiTiles.some(t => kindOf(t) === kindOf(matchTile))) ? matchTile : null
  const waitInfo = useMemo(() => {
    if (deal.active || ph.type === 'roundEnd' || ph.type === 'gameEnd') return null
    const p = s.players[0]
    if (riichiMode && waitCandidate === null) return null
    // 自分の番で牌を選んでいないとき：リーチ後（ツモ切りだけ）以外は出さない
    if (waitCandidate === null && p.hand.length + p.melds.length * 3 === 14 && !p.riichi) return null
    const remove = waitCandidate ?? (p.hand.length + p.melds.length * 3 === 14 ? p.drawn : null)
    const hand = remove === null ? p.hand : p.hand.filter(t => t !== remove)
    if (hand.length + p.melds.length * 3 !== 13) return null
    const waits = waitingKinds(toCounts(hand), p.melds.length)
    if (!waits.length) return null
    const visible = visibleCounts(s, 0), own = toCounts(p.hand)
    const furiten = p.furitenTemp || p.furitenRiichi || isDiscardFuriten(s, 0, hand) || (waitCandidate !== null && waits.includes(kindOf(waitCandidate)))
    const list = waits.map(kind => ({ kind, remaining: Math.max(0, 4 - own[kind] - visible[kind]) }))
    // 役の有無（リーチ宣言中・リーチ後はリーチが役になる）
    let details: ReturnType<typeof waitDetails> = []
    try { details = waitDetails(s, 0, hand, list) } catch { details = [] }
    const yakuless = (k: number) => !(riichiMode || p.riichi) && !details.find(d => d.kind === k)?.dama
    return { waits: list.map(w => ({ ...w, noYaku: yakuless(w.kind) })), furiten }
    // Game state is mutable; ver is its revision key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, deal.active, riichiMode, waitCandidate, ph.type])
  const waitKey = waitInfo?.waits.map(w => w.kind).join(',') ?? ''
  // 牌を選んでいる間だけ自動で開く。それ以外は「！」で開く
  useEffect(() => { setWaitOpen(waitCandidate !== null && !!waitKey) }, [waitKey, waitCandidate])
  useEffect(() => {setWaitOpen(false); setHeldTile(null)}, [s.roundNo])
  // 河でいちばん新しい捨て牌（誰が切ったかに関わらず）。鳴き・ロンの確認が出ているときは、強く目立たせる
  const lastDiscard = (() => {
    // ロンで終わった局は、和了牌（放銃した牌）
    const ron = ph.type === 'roundEnd' ? s.roundResult?.wins.find((w) => w.from !== null) : undefined
    if (ron && ron.from !== null) return { seat: ron.from, index: s.players[ron.from].discards.length - 1, strong: false }
    if (ph.type === 'roundEnd' || ph.type === 'gameEnd') return null
    const strong = myResponse
    if (ph.type === 'response') {
      const p = s.players[ph.from]
      return { seat: ph.from, index: p.discards.length - 1, strong }
    }
    let bestSeat = -1
    let bestIndex = -1
    let bestSeq = -1
    for (let seat = 0; seat < s.players.length; seat++) {
      const ds = s.players[seat].discards
      for (let index = 0; index < ds.length; index++) {
        const q = ds[index].seq ?? -1
        if (q > bestSeq) {
          bestSeq = q
          bestSeat = seat
          bestIndex = index
        }
      }
    }
    return bestSeq >= 0 ? { seat: bestSeat, index: bestIndex, strong: false } : null
  })()
  const resultShown = (ph.type === 'roundEnd' || ph.type === 'gameEnd') && !hideResult
  const resultHidden = (ph.type === 'roundEnd' || ph.type === 'gameEnd') && hideResult
  const isEnd = ph.type === 'roundEnd' || ph.type === 'gameEnd'
  // 学習ポップアップと連動した牌の強調（手牌・河）。3D描画は data-coach を読んで色枠とアイコンを描く
  useLayoutEffect(() => {
    const root = document.querySelector('.game')
    if (!root) return
    root.querySelectorAll('[data-coach]').forEach((el) => el.removeAttribute('data-coach'))
    const ORDER = ['dora', 'shape', 'suji', 'recommend', 'safe', 'danger']
    const role = new Map<Element, string>()
    for (const h of coach.highlights) {
      const els = h.where === 'hand' ? root.querySelectorAll<HTMLElement>('.hand-area [data-hand-id]') : root.querySelectorAll<HTMLElement>('.river .tile[data-discard-id]')
      els.forEach((el) => {
        const id = Number(h.where === 'hand' ? el.dataset.handId : el.dataset.discardId)
        if (!(h.kinds?.includes(id >> 2) || h.tiles?.includes(id))) return
        const cur = role.get(el)
        if (!cur || ORDER.indexOf(h.role) > ORDER.indexOf(cur)) role.set(el, h.role)
      })
    }
    role.forEach((r, el) => el.setAttribute('data-coach', r))
  })
  // 相手の手牌：練習モードがオンのとき、または結果を隠して卓を見ているとき（局の終わり・終局のあと）
  const showHands = settings.openHands || resultHidden || !!settings.telepathy
  const hideResultNow = () => {
    setAimView(false)
    setHideResult(true)
  }

  return (
    <div className={`game ${showHands ? 'hands-on' : ''} ${settings.sideFabsHidden ? 'side-fabs-hidden' : ''}`} data-motion-speed={settings.speed} data-deal-count={deal.count}
      data-fx-dora={doraKinds.join(' ')} data-fx-match={matchKind}
      data-fx-win-tiles={ph.type === 'roundEnd' ? s.roundResult?.wins.map(w => w.tile).join(' ') ?? '' : ''}>
      <div className="topbar">
        <button className="icon-btn" onClick={() => setMenu(true)} aria-label="メニュー">
          ⚙
        </button>
        <div className="dora-box">
          <div className="dora-indicators" title={`ドラ: ${dora.map((t) => kindLabel(doraFromIndicator(kindOf(t)))).join('・')}`}>
            {Array.from({ length: 5 }, (_, i) => i < dora.length
              ? <TileView key={i} kind={kindOf(dora[i])} red={isRedTile(dora[i])} className="tile-xs" />
              : <TileView key={i} kind={0} back className="tile-xs" />)}
          </div>
          <span className="dora-label">ドラ表示牌</span>
          <div className="dora-counters"><span>供託 {s.riichiSticks}</span><span>本場 {s.honba}</span></div>
        </div>
        {undo.length > 0 && hintMode !== 'off' ? (
          <button className="icon-btn" onClick={doUndo} aria-label="待った">
            ↩
          </button>
        ) : null}
      </div>

      <Table
        s={s}
        bubble={bubble}
        lastDiscard={lastDiscard}
        onAim={hintMode !== 'off' && !isEnd ? () => { setAimView(true); setCoachOpen(true) } : undefined}
        onHands={!isEnd ? () => onSettingsChange({ ...settings, openHands: !settings.openHands }) : undefined}
        handsOn={showHands}
        onNames={() => onSettingsChange({ ...settings, showNames: !settings.showNames })}
        onEff={hintMode !== 'off' && !isEnd ? () => onSettingsChange({ ...settings, showEff: !settings.showEff }) : undefined}
        effOn={settings.showEff}
        namesOn={settings.showNames}
      />
      {riichiMode && !isEnd ? <div className="fx-riichi-guide">リーチする牌を選んでください</div> : null}
      {waitInfo && !isEnd ? <>
        <button className="fx-wait-toggle" aria-label="待ち牌を表示" aria-expanded={waitOpen} onClick={() => setWaitOpen(v => !v)}>！</button>
        {waitOpen ? <div className="fx-wait-box" role="status">
          <div className="fx-wait-heading"><b>{waitCandidate !== null ? `${kindLabel(kindOf(waitCandidate))} 切りの待ち` : '待ち牌（形）'}</b><button onClick={() => setWaitOpen(false)} aria-label="待ち牌を閉じる">×</button></div>
          <div className="fx-waits">{waitInfo.waits.map(w => <div className={`fx-wait-item${w.noYaku ? ' fx-no-yaku' : ''}`} key={w.kind}><TileView kind={w.kind}/><small>残り{w.remaining}枚</small>{w.noYaku ? <em>役なし</em> : null}</div>)}</div>
          {waitInfo.furiten ? <div className="fx-furiten">フリテン（ロン不可）</div> : null}
          <small>残り枚数は公開情報から計算</small>
        </div> : null}
      </> : null}
      {fbPopup && feedback && hintMode === 'after' && !coachOpen && !isEnd && !coach.popup ? (
        <div className={`fb-popup fb-${feedback.verdict}`} role="status" aria-live="polite">
          <div className="fb-popup-head">
            <span className={`vbadge v-${feedback.verdict}`}>{VERDICT_LABEL[feedback.verdict]}</span>
            <b>{feedback.title}</b>
            <button className="fb-popup-close" onClick={() => setFbPopup(false)} aria-label="評価を閉じる">×</button>
          </div>
          {feedback.lines.slice(0, 2).map((l, i) => (
            <div key={i} className={`fb-popup-line ${l.startsWith('⚠') ? 'warn' : ''}`}>{l}</div>
          ))}
          <div className="fb-popup-actions">
            {feedback.lines.length > 2 || (feedback.terms?.length ?? 0) > 0 ? (
              <button onClick={() => { setFbPopup(false); setAimView(false); setCoachOpen(true) }}>くわしく</button>
            ) : null}
            {undo.length > 0 && feedback.verdict !== 'best' ? <button onClick={doUndo}>↩ 待った</button> : null}
          </div>
        </div>
      ) : null}
      {coach.popup && ph.type !== 'gameEnd' ? (
        coach.popup.matches.length ? (
          <CoachPopup key={coach.popup.id} matches={coach.popup.matches} manual={coach.popup.manual} onClose={coach.close} onMute={coach.mute} onPage={coach.setPage} atEnd={isEnd} />
        ) : (
          <div className="coach-popup cp-empty" role="status">
            <div className="cp-head"><b className="cp-title">📘 学習</b><button className="cp-x" onClick={coach.close} aria-label="閉じる">×</button></div>
            <div className="cp-body"><p className="cp-line">今の局面に該当する学習パターンはありません。</p></div>
          </div>
        )
      ) : null}
      {!isEnd ? (
        <button
          className="side-fabs-toggle"
          onClick={() => onSettingsChange({ ...settings, sideFabsHidden: !settings.sideFabsHidden })}
          aria-label={settings.sideFabsHidden ? '左のボタンを出す' : '左のボタンをしまう'}
          aria-expanded={!settings.sideFabsHidden}
        >
          {settings.sideFabsHidden ? '›' : '‹'}
        </button>
      ) : null}
      {!isEnd ? (
        <button className={`tp-fab ${telepathy ? 'on' : ''}`} onClick={() => onSettingsChange({ ...settings, telepathy: !telepathy })} aria-pressed={telepathy}>
          🔮 テレパシー{telepathy ? ' ON' : ''}
        </button>
      ) : null}
      {telepathy && thought && thought.seat === s.turn && ph.type === 'action' && !isEnd ? (
        <TelepathyBubble thought={thought} name={displayName(s, thought.seat)} />
      ) : null}
      {tpWaiting && !thought && !isEnd ? (
        <div className={`tp-prompt tp-seat-${s.turn}`}>
          👆 タップで{displayName(s, s.turn)}の{ph.type === 'draw' ? 'ツモ' : '心の声'}
        </div>
      ) : null}
      {!isEnd && settings.coachEnabled !== false ? (
        <button className={`learn-fab ${coach.popup ? 'on' : ''}`} onClick={() => (coach.popup ? coach.close() : coach.openManual())} aria-label="今の局面の解説を見る">
          📘<span>学習</span>
        </button>
      ) : null}
      <button className="coach-handle" aria-label="打ち筋サポートを開く" aria-expanded={coachOpen}
        onClick={() => { setAimView(false); setCoachOpen(true) }}
        onTouchStart={(e) => { coachTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
        onTouchEnd={(e) => { const start = coachTouch.current; coachTouch.current = null; if (start && start.x - e.changedTouches[0].clientX > 25) { setAimView(false); setCoachOpen(true) } }}>
        <span>‹</span><span>サポート</span>
      </button>
      <div className="bottom">
        <aside className={`wide-coach ${coachOpen ? 'open' : ''}`} aria-label="打ち筋サポート" aria-hidden={!coachOpen}
          onTouchStart={(e) => { coachTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
          onTouchEnd={(e) => { const start = coachTouch.current; coachTouch.current = null; const end = e.changedTouches[0]; if (start && end.clientX - start.x > 55 && Math.abs(end.clientY - start.y) < 50) setCoachOpen(false) }}>
          <div className="wide-coach-title">打ち筋サポート <button className="coach-close" onClick={() => setCoachOpen(false)} aria-label="サポートを閉じる">×</button></div>
          <div className="coach-tabs" role="tablist">
            <button role="tab" aria-selected={supportTab === 'hint'} className={supportTab === 'hint' ? 'on' : ''} onClick={() => setSupportTab('hint')}>ヒント</button>
            <button role="tab" aria-selected={supportTab === 'ai'} className={supportTab === 'ai' ? 'on' : ''} onClick={() => setSupportTab('ai')}>🧠 AI思考</button>
          </div>
          {supportTab === 'ai' ? <AiMonitor s={s} ver={ver} /> : (<>
        <div className="hint-switch">
          {(['before', 'after', 'off'] as HintMode[]).map((m) => (
            <button key={m} className={hintMode === m ? 'on' : ''} onClick={() => setHintMode(m)}>
              {m === 'before' ? '打つ前' : m === 'after' ? '打った後' : 'なし'}
            </button>
          ))}
        </div>
        {hintMode !== 'off' ? (
          <div className="policy-bar" role="group" aria-label="自分の方針">
            <span className="policy-label">方針</span>
            {POLICIES.map((o) => (
              <button
                key={o.v}
                className={`policy-btn ${settings.policy === o.v ? 'on' : ''} policy-${o.v}`}
                onClick={() => onSettingsChange({ ...settings, policy: o.v })}
                aria-pressed={settings.policy === o.v}
                title={o.desc}
              >
                {o.label}
              </button>
            ))}
          </div>
        ) : null}
          {showHands ? <HandsPanel s={s} seats={[1, 2, 3]} variant="live" /> : null}
          {aimView && hintMode !== 'off' && !isEnd ? <AimPanel s={s} onClose={() => setAimView(false)} /> : (
            <div className="panel-wrap">{panel ?? <div className="wide-coach-empty">{hintMode === 'off' ? 'サポートなしで対局中' : '相手の打牌を待っています。'}</div>}</div>
          )}
          </>)}
        </aside>
        <div className="actions">
          {buttons}
        </div>
        {kanPick && turnOpts ? (
          <div className="picker">
            {[...turnOpts.ankan.map((k) => ({ k, t: 'ankan' as const })), ...turnOpts.kakan.map((k) => ({ k, t: 'kakan' as const }))].map(({ k, t }) => (
              <button key={`${t}${k}`} className="pick" onClick={() => doTurn({ type: t, kind: k })}>
                <TileView kind={k} className="tile-xs" /> {t === 'ankan' ? '暗槓' : '加槓'}
              </button>
            ))}
            <button className="pick" onClick={() => setKanPick(false)}>
              やめる
            </button>
          </div>
        ) : null}
        {chiPick ? (
          <div className="picker">
            {chiPick.map((v, i) => (
              <button key={i} className="pick" onClick={() => doRespond({ type: 'chi', tiles: v })}>
                {v.map((t) => (
                  <TileView key={t} kind={kindOf(t)} red={isRedTile(t)} className="tile-xs" />
                ))}
              </button>
            ))}
            <button className="pick" onClick={() => setChiPick(null)}>
              やめる
            </button>
          </div>
        ) : null}
        <div className="hand-area">
          <div className="hand">
            {handTiles.map(renderHandTile)}
            {drawn !== null ? (
              <>
                <div className="drawn-gap" />
                {renderHandTile(drawn)}
              </>
            ) : null}
          </div>
          {me.melds.length > 0 ? (
            <div className="my-melds">
              {me.melds.map((m, i) => (
                <MeldView key={i} meld={m} seat={0} />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {resultShown && ph.type === 'roundEnd' ? (
        <RoundFlow key={s.roundNo} s={s} onNext={() => { nextRound(gameRef.current); bump() }} details={
        <RoundResultOverlay
          s={s}
          feedback={hintMode === 'off' ? [] : roundFeedback}
          onNext={() => {
            nextRound(gameRef.current)
            bump()
          }}
          onUndo={undo.length > 0 && hintMode !== 'off' ? doUndo : undefined}
          onHide={hideResultNow}
        />} />
      ) : null}
      {resultHidden ? (
        <div className="result-bar">
          <div className="result-bar-title">{ph.type === 'roundEnd' ? s.roundResult?.title : '終局'}</div>
          <div className="result-bar-buttons">
            <button className="btn btn-sub" onClick={() => setHideResult(false)}>
              📋 結果を見る
            </button>
            {ph.type === 'roundEnd' ? (
              <button
                className="btn btn-main"
                onClick={() => {
                  nextRound(gameRef.current)
                  bump()
                }}
              >
                {s.next?.over ? '最終結果へ' : '次の局へ'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {guide ? (
        <div className="overlay" onClick={() => setGuide(null)}>
          <div className="overlay-card guide-modal" onClick={(e) => e.stopPropagation()}>
            <div className="menu-title">守りの基本：現物・スジ・カベ</div>
            <SafetyGuide focus={guide} />
            <div className="overlay-buttons">
              <button className="btn btn-main" onClick={() => setGuide(null)}>
                閉じて対局にもどる
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {resultShown && ph.type === 'gameEnd' ? <FinalFlow s={s} onAgain={onNewGame} onTitle={onExit} onReport={onOpenReport} onCoach={onOpenCoach} details={<GameEndOverlay s={s} onAgain={onNewGame} onTitle={onExit} onHide={hideResultNow} onReport={onOpenReport} onCoach={onOpenCoach} />} /> : null}

      {menu ? (
        <div className="overlay" onClick={() => setMenu(false)}>
          <div className="menu-card" onClick={(e) => e.stopPropagation()}>
            <div className="menu-title">メニュー</div>
            <button className="btn btn-sub" disabled={undo.length === 0} onClick={doUndo}>
              ↩ 待った（1手戻す）
            </button>
            <label className="menu-row">
              <input type="checkbox" checked={settings.coachEnabled !== false} onChange={(e) => onSettingsChange({ ...settings, coachEnabled: e.target.checked })} data-testid="menu-coach" />
              学習コーチ（解説・ハイライト）
            </label>
            <label className="menu-row">
              <input type="checkbox" checked={settings.showNames} onChange={(e) => onSettingsChange({ ...settings, showNames: e.target.checked })} />
              牌の名前を表示
            </label>
            <label className="menu-row">
              <input type="checkbox" checked={settings.openHands} onChange={(e) => onSettingsChange({ ...settings, openHands: e.target.checked })} />
              👀 相手の手牌を見る（練習モード）
            </label>
            <label className="menu-row">
              <input type="checkbox" checked={settings.se} onChange={(e) => onSettingsChange({ ...settings, se: e.target.checked })} />
              効果音
            </label>
            <label className="menu-row">
              <input type="checkbox" checked={settings.autoPassCalls} onChange={(e) => onSettingsChange({ ...settings, autoPassCalls: e.target.checked })} />
              鳴きの確認をしない（ロン以外スルー）
            </label>
            <div className="menu-row">
              速さ：
              {(['slow', 'normal', 'fast'] as const).map((sp) => (
                <button key={sp} className={`chip ${settings.speed === sp ? 'on' : ''}`} onClick={() => onSettingsChange({ ...settings, speed: sp })}>
                  {sp === 'slow' ? 'ゆっくり' : sp === 'normal' ? 'ふつう' : 'はやい'}
                </button>
              ))}
            </div>
            <button className="btn btn-sub" onClick={onOpenHelp}>
              📖 役・用語の解説
            </button>
            <button className="btn btn-sub" onClick={() => { persist(gameRef.current); onExit() }}>
              中断してタイトルへ（続きから再開できます）
            </button>
            <button className="btn btn-main" onClick={() => setMenu(false)}>
              対局に戻る
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function dangerClass(score: number): string {
  if (score <= 0) return 'safe'
  if (score <= 15) return 'low'
  if (score <= 35) return 'mid'
  if (score <= 60) return 'high'
  return 'max'
}

function tagText(tag: HintTag, rank: number): string {
  if (tag === 'best') return 'おすすめ'
  if (tag === 'good') return `良い（${rank}番目）`
  if (tag === 'ok') return `まあまあ（${rank}番目）`
  if (tag === 'bad') return '非推奨'
  return '切れない'
}

function waitsOf(s: GameState) {
  const p = s.players[0]
  const hand = p.drawn !== null ? p.hand.filter((t) => t !== p.drawn) : p.hand
  return waitingKinds(toCounts(hand), p.melds.length)
}
