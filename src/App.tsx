import { useEffect, useRef, useState } from 'react'
import type { Feedback } from './engine/advisor'
import { createGame, ranking, roundLabel, type GameState } from './engine/game'
import { configureSound } from './sound'
import { configureBgm, setBgm } from './bgm'
import type { Rules } from './engine/rules'
import { GameScreen } from './screens/GameScreen'
import { EMPTY_QUIZ, loadQuizProgress, saveQuizProgress, summarize, type QuizProgress } from './quiz/progress'
import { QUESTIONS } from './quiz'
import type { RoundEvent } from './learn/replayAnalyzer'
import { saveCpuLog, type CpuLogEntry } from './learn/cpuLog'
import { saveKifu, type LiveKifu } from './learn/kifu'
import { addReport, loadReports, saveReports, toDecisions, type GameReport, type ReportRound } from './report/report'
import { HelpScreen } from './screens/HelpScreen'
import { ReportScreen } from './screens/ReportScreen'
import { CoachScreen, type CoachTab } from './screens/CoachScreen'
import { loadCoachStore, mastery } from './coach/store'
import { CATALOG } from './coach/catalog'
import { QuizScreen } from './screens/QuizScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { TitleScreen } from './screens/TitleScreen'
import { CpuSetupScreen } from './screens/CpuSetupScreen'
import { proAvatarUrl } from './components/CpuAvatar'
import { recordGame, recordRound } from './stats/cpuStats'
import { CPU_SEATS, drawSeatAvatars, loadLastSetup, loadSetup, saveLastSetup, toIdentity, type CpuSetup, type SeatAvatars } from './cpuSetup'
import {
  EMPTY_STATS,
  loadRules,
  loadSavedGame,
  loadSettings,
  loadStats,
  saveGame,
  saveRules,
  saveSettings,
  saveStats,
  type AppSettings,
  type PlayStats,
} from './settings'

type Screen = 'title' | 'cpuSetup' | 'game' | 'settings' | 'help' | 'quiz' | 'report' | 'coach'

function isValidSave(g: GameState | null): g is GameState {
  return !!g && g.version === 1 && Array.isArray(g.players) && g.players.length === 4 && g.phase?.type !== 'gameEnd'
}

export function App() {
  const [screen, setScreen] = useState<Screen>('title')
  const [back, setBack] = useState<Screen>('title')
  const [settings, setSettings] = useState<AppSettings>(loadSettings)
  const [rules, setRules] = useState<Rules>(loadRules)
  const [stats, setStats] = useState<PlayStats>(loadStats)
  const [quiz, setQuiz] = useState<QuizProgress>(loadQuizProgress)
  const [game, setGame] = useState<GameState | null>(null)
  const [gameKey, setGameKey] = useState(0)
  const [reports, setReports] = useState<GameReport[]>(loadReports)
  const [reportId, setReportId] = useState<string | null>(null)
  const [coachTab, setCoachTab] = useState<CoachTab>('status')
  // 今の対局の、局ごとの打牌の記録（終局でレポートにまとめる）
  const draftRounds = useRef<ReportRound[]>([])
  const lastReportId = useRef<string | null>(null)
  const [saved, setSaved] = useState<GameState | null>(() => {
    const g = loadSavedGame<GameState>()
    return isValidSave(g) ? g : null
  })

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => configureSound(settings.se, settings.seVolume / 100), [settings.se, settings.seVolume])
  useEffect(() => configureBgm(settings.bgm !== false, (settings.bgmVolume ?? 70) / 100), [settings.bgm, settings.bgmVolume])
  // 対局以外の画面のBGM（対局中は GameScreen が場面ごとに決める）
  useEffect(() => {
    if (screen === 'game') return
    setBgm(screen === 'report' || screen === 'coach' ? 'analysis' : screen === 'title' ? 'home' : 'study')
  }, [screen])
  useEffect(() => saveRules(rules), [rules])
  useEffect(() => saveStats(stats), [stats])
  useEffect(() => saveQuizProgress(quiz), [quiz])
  useEffect(() => saveReports(reports), [reports])

  const startNew = (setup: CpuSetup, avatars: SeatAvatars = drawSeatAvatars()) => {
    const g = createGame(rules)
    // 席ごとの CPU（キャラクター・強さ・名前・アイコン）。風は局ごとに変わるので別管理
    // 標準CPUの見た目は、新しい対局ごとに抽選する（対局の乱数とは別）。局が進んでも変えない
    for (const seat of CPU_SEATS) g.players[seat].cpu = toIdentity(setup, seat, avatars)
    // 選んだ3名の画像を先に読み込んでおく（実名表示・画像入りの版だけ）
    for (const seat of CPU_SEATS) {
      const u = proAvatarUrl(g.players[seat].cpu?.profileId, g.players[seat].cpu?.real, g.players[seat].cpu?.avatarId)
      if (u) new Image().src = u
    }
    saveLastSetup(setup)
    saveGame(g)
    draftRounds.current = []
    lastReportId.current = null
    setGame(g)
    setGameKey((k) => k + 1)
    setScreen('game')
  }

  const resume = () => {
    if (!saved) return
    // 途中から再開した対局は、再開後の打牌だけを分析する
    draftRounds.current = []
    lastReportId.current = null
    setGame(saved)
    setGameKey((k) => k + 1)
    setScreen('game')
  }

  const openHelp = (from: Screen) => {
    setBack(from)
    setScreen('help')
  }

  const onRoundFinished = (s: GameState, fb: Feedback[], events: RoundEvent[] = []) => {
    recordRound(s)
    setStats((st) => {
      const n = structuredClone(st)
      n.rounds++
      const res = s.roundResult
      if (res) {
        if (res.wins.some((w) => w.winner === 0)) n.wins++
        if (res.wins.some((w) => w.from === 0)) n.dealIns++
      }
      if (s.players[0].riichi) n.riichi++
      for (const f of fb) n.verdicts[f.verdict]++
      return n
    })
    const res = s.roundResult
    const delta = res?.scoreDelta[0] ?? 0
    draftRounds.current.push({
      label: roundLabel(s),
      rn: s.roundNo,
      decisions: toDecisions(fb),
      delta,
      events,
      ...(res?.wins.some((w) => w.winner === 0) ? { win: delta } : {}),
      ...(res?.wins.some((w) => w.from === 0) ? { dealIn: -delta } : {}),
      ...(res ? { rankAfter: ranking(s, res.scoresAfter).indexOf(0) + 1 } : {}),
    })
  }

  const onGameFinished = (s: GameState, cpuLog: CpuLogEntry[] = [], kifu?: LiveKifu) => {
    recordGame(s)
    const order = s.final?.order ?? ranking(s)
    setStats((st) => {
      const n = structuredClone(st)
      n.games++
      n.ranks[order.indexOf(0)]++
      return n
    })
    if (draftRounds.current.some((r) => r.decisions.length > 0)) {
      const now = Date.now()
      const rep: GameReport = {
        id: String(now),
        date: now,
        rounds: draftRounds.current,
        rank: order.indexOf(0) + 1,
        points: s.final?.points[0] ?? null,
      }
      lastReportId.current = rep.id
      setReports((list) => addReport(list, rep))
      saveCpuLog(rep.id, cpuLog)
      if (kifu) saveKifu({ id: rep.id, date: now, rounds: kifu.rounds })
    }
    draftRounds.current = []
    setSaved(null)
  }

  if (screen === 'game' && game) {
    return (
      <div className={`app ${settings.showNames ? 'show-names' : ''}`}>
        <GameScreen
          key={gameKey}
          initial={game}
          settings={settings}
          onSettingsChange={setSettings}
          onExit={() => {
            const g = loadSavedGame<GameState>()
            setSaved(isValidSave(g) ? g : null)
            setScreen('title')
          }}
          onNewGame={() => startNew(loadLastSetup(settings.cpuLevel) ?? loadSetup(settings.cpuLevel))}
          onGameFinished={onGameFinished}
          onRoundFinished={onRoundFinished}
          onOpenHelp={() => openHelp('game')}
          onOpenReport={() => {
            setReportId(lastReportId.current)
            setScreen('report')
          }}
          onOpenCoach={() => {
            setCoachTab('review')
            setScreen('coach')
          }}
        />
      </div>
    )
  }
  if (screen === 'cpuSetup') {
    return (
      <div className="app">
        <CpuSetupScreen
          initial={loadSetup(settings.cpuLevel)}
          rules={rules}
          onRules={setRules}
          onBack={() => setScreen('title')}
          onStart={startNew}
        />
      </div>
    )
  }
  if (screen === 'help') {
    return (
      <div className="app">
        <HelpScreen
          onBack={() => setScreen(back === 'game' && game ? 'game' : 'title')}
        />
      </div>
    )
  }
  if (screen === 'quiz') {
    return (
      <div className="app">
        <QuizScreen
          progress={quiz}
          showNames={settings.showNames}
          onProgress={setQuiz}
          onResetProgress={() => setQuiz(structuredClone(EMPTY_QUIZ))}
          onBack={() => setScreen('title')}
        />
      </div>
    )
  }
  if (screen === 'coach') {
    return (
      <div className="app">
        <CoachScreen key={coachTab} initialTab={coachTab} onBack={() => setScreen('title')} />
      </div>
    )
  }
  if (screen === 'report') {
    return (
      <div className="app">
        <ReportScreen reports={reports} initialId={reportId} onBack={() => setScreen('title')} />
      </div>
    )
  }
  if (screen === 'settings') {
    return (
      <div className="app">
        <SettingsScreen rules={rules} settings={settings} onRules={setRules} onSettings={setSettings} onBack={() => setScreen('title')} />
      </div>
    )
  }
  const coachStore = loadCoachStore()
  const coachMastered = CATALOG.filter((c) => mastery(coachStore.stats[c.id]) === 'mastered').length
  return (
    <div className="app">
      <TitleScreen
        canResume={!!saved}
        stats={stats}
        rules={rules}
        settings={settings}
        onStart={() => setScreen('cpuSetup')}
        onResume={resume}
        onSettings={() => setScreen('settings')}
        onHelp={() => openHelp('title')}
        onQuiz={() => setScreen('quiz')}
        onReport={() => {
          setReportId(null)
          setScreen('report')
        }}
        reportCount={reports.length}
        coachMastered={coachMastered}
        coachTotal={CATALOG.length}
        coachMistakes={coachStore.mistakes.length}
        onCoach={() => {
          setCoachTab('status')
          setScreen('coach')
        }}
        quizMastered={summarize(quiz, QUESTIONS.map((q) => q.id)).mastered}
        quizTotal={QUESTIONS.length}
        onResetStats={() => setStats(structuredClone(EMPTY_STATS))}
      />
    </div>
  )
}
