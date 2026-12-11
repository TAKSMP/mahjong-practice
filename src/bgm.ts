// BGM：場面ごとの曲をループ再生し、場面が変わったら切り替える。
// ・曲は public/bgm/ に置き、必要になった曲だけ読み込む。
// ・単体HTML版は、GitHub Pages に置いた同じファイルを読み込む（埋め込むと数十MBになるため）。
// ・スマホは「指を離した」操作（touchend／click）でしか再生を許可しないので、その操作で最初の再生を始める。
// ・iPhone は再生を許可した audio 要素でしか、あとから自動で曲を切り替えられないため、要素は1つだけ使う。
// ・iPhone は audio 要素の音量を変えられないので、曲のファイル自体を控えめな大きさにしてある。

export type BgmKey =
  | 'home'
  | 'study'
  | 'analysis'
  | 'normal-child'
  | 'normal-dealer'
  | 'all-last'
  | 'haitei'
  | 'riichi-other'
  | 'riichi-self'
  | 'riichi-both'
  | 'score'

const BASE: string = (import.meta.env.VITE_BGM_BASE as string | undefined) ?? './bgm/'
const FADE_MS = 700

let el: HTMLAudioElement | null = null
let current: BgmKey | null = null
let wanted: BgmKey | null = null
let enabled = true
let volume = 0.7
let unlocked = false
let fadeTimer = 0
let switching = 0

declare global {
  interface Window {
    /** テスト用：鳴らしたいBGMと、実際に鳴っているBGM */
    __bgm?: BgmKey | null
    __bgmPlaying?: BgmKey | null
  }
}

function audio(): HTMLAudioElement {
  if (el) return el
  el = new Audio()
  el.loop = true
  el.preload = 'auto'
  el.setAttribute('playsinline', '')
  el.addEventListener('playing', () => (window.__bgmPlaying = current))
  el.addEventListener('pause', () => (window.__bgmPlaying = null))
  return el
}

const level = () => (enabled ? volume : 0)

function fade(target: number, ms: number, then?: () => void) {
  const a = audio()
  window.clearInterval(fadeTimer)
  const from = a.volume
  const steps = Math.max(1, Math.round(ms / 40))
  let i = 0
  if (ms <= 0) {
    a.volume = target
    then?.()
    return
  }
  fadeTimer = window.setInterval(() => {
    i++
    try {
      a.volume = Math.max(0, Math.min(1, from + ((target - from) * i) / steps))
    } catch {
      /* 音量を変えられない端末 */
    }
    if (i >= steps) {
      window.clearInterval(fadeTimer)
      then?.()
    }
  }, 40)
}

function playNow(key: BgmKey) {
  const a = audio()
  const id = ++switching
  if (current !== key) {
    current = key
    a.src = `${BASE}${key}.mp3`
  }
  try {
    a.volume = 0
  } catch {
    /* 無視 */
  }
  a.play().then(
    () => {
      if (id === switching) fade(level(), FADE_MS)
    },
    () => {
      // まだ再生を許可されていない。次の操作でやり直す
      if (id === switching) unlocked = false
    },
  )
}

function apply() {
  window.__bgm = wanted
  if (!unlocked) return
  const a = audio()
  if (!wanted || !enabled) {
    switching++
    if (!a.paused) fade(0, 400, () => a.pause())
    return
  }
  if (current === wanted && !a.paused) {
    fade(level(), 300)
    return
  }
  if (!a.paused && current) {
    const id = ++switching
    fade(0, FADE_MS, () => {
      if (id !== switching) return
      if (wanted) playNow(wanted)
    })
    return
  }
  playNow(wanted)
}

/** 場面のBGMを指定する（同じ曲なら、そのまま続きを流す。null で止める） */
export function setBgm(key: BgmKey | null) {
  if (key === wanted) return
  wanted = key
  apply()
}

export function configureBgm(on: boolean, vol: number) {
  if (on === enabled && vol === volume) return
  enabled = on
  volume = Math.max(0, Math.min(1, vol))
  apply()
}

/** 再生を許可する操作（touchend／click／keydown）の中で呼ぶ */
export function unlockBgm() {
  if (unlocked) return
  unlocked = true
  const a = audio()
  if (wanted && enabled) {
    playNow(wanted)
  } else {
    // 曲がない画面でも、この操作で要素の再生を許可しておく
    a.muted = true
    a.play()
      .then(() => {
        a.pause()
        a.muted = false
      })
      .catch(() => {
        a.muted = false
        unlocked = false
      })
  }
}

if (typeof document !== 'undefined') {
  // 別のアプリに切り替えたら止め、戻ったら続きから流す
  document.addEventListener('visibilitychange', () => {
    if (!el || !unlocked) return
    if (document.visibilityState === 'hidden') el.pause()
    else if (enabled && wanted && current === wanted) el.play().catch(() => {})
  })
}
