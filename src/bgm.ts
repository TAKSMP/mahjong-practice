// BGM：場面ごとの曲を、ループ再生・クロスフェードで切り替える。
// 曲のファイルは public/bgm/ に置き、必要になった曲だけ読み込む（最初の表示を重くしない）。
// 単体HTML版は、GitHub Pages に置いた同じファイルを読み込む（ファイルに埋め込むと数十MBになるため）。
import { audioContext } from './sound'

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
/** 曲どうしの切り替え（秒） */
const FADE = 0.9
/** 設定の音量 100 のときの実際の大きさ（効果音より控えめに） */
const MAX_GAIN = 0.42

interface Deck {
  el: HTMLAudioElement
  gain: GainNode | null
  key: BgmKey | null
  timer: number
}

let decks: Deck[] = []
let active = 0
let wanted: BgmKey | null = null
let enabled = true
let volume = 0.5
let unlocked = false

declare global {
  interface Window {
    /** テスト用：今のBGM */
    __bgm?: BgmKey | null
  }
}

function makeDeck(): Deck {
  const el = new Audio()
  el.loop = true
  el.preload = 'auto'
  el.crossOrigin = 'anonymous'
  ;(el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true
  let gain: GainNode | null = null
  const ctx = audioContext()
  if (ctx) {
    try {
      // iPhone は audio 要素の音量を変えられないので、Web Audio を通して音量を調整する
      const src = ctx.createMediaElementSource(el)
      gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(gain).connect(ctx.destination)
    } catch {
      gain = null
    }
  }
  if (!gain) el.volume = 0
  return { el, gain, key: null, timer: 0 }
}

function ensureDecks() {
  if (!decks.length) decks = [makeDeck(), makeDeck()]
}

const level = () => (enabled ? volume * MAX_GAIN : 0)

function fadeTo(d: Deck, target: number, sec: number, then?: () => void) {
  window.clearInterval(d.timer)
  const ctx = audioContext()
  if (d.gain && ctx) {
    const g = d.gain.gain
    const now = ctx.currentTime
    g.cancelScheduledValues(now)
    g.setValueAtTime(g.value, now)
    g.linearRampToValueAtTime(target, now + sec)
    if (then) d.timer = window.setTimeout(then, sec * 1000 + 30)
    return
  }
  // Web Audio が使えない端末：audio 要素の音量で少しずつ変える
  const from = d.el.volume
  const steps = Math.max(1, Math.round(sec * 20))
  let i = 0
  d.timer = window.setInterval(() => {
    i++
    d.el.volume = Math.max(0, Math.min(1, from + ((target - from) * i) / steps))
    if (i >= steps) {
      window.clearInterval(d.timer)
      then?.()
    }
  }, 50)
}

function start() {
  window.__bgm = wanted
  if (!unlocked || typeof window === 'undefined') return
  ensureDecks()
  const cur = decks[active]
  if (!wanted || !enabled) {
    if (cur.key) fadeTo(cur, 0, FADE, () => cur.el.pause())
    return
  }
  if (cur.key === wanted && !cur.el.paused) {
    fadeTo(cur, level(), 0.3)
    return
  }
  // 今の曲を小さくしながら、もう一方で次の曲を始める
  if (cur.key && cur.key !== wanted) {
    const old = cur
    fadeTo(old, 0, FADE, () => {
      old.el.pause()
      old.key = null
    })
    active = 1 - active
  }
  const d = decks[active]
  if (d.key !== wanted) {
    d.key = wanted
    d.el.src = `${BASE}${wanted}.mp3`
    d.el.currentTime = 0
  }
  if (d.gain) d.gain.gain.value = 0
  else d.el.volume = 0
  d.el.play().then(
    () => fadeTo(d, level(), FADE),
    () => {
      // 再生できなかった（操作の前など）。次の操作のときに、やり直す
      d.key = null
      unlocked = false
    },
  )
}

/** 場面のBGMを指定する（同じ曲なら続きを流す。null で止める） */
export function setBgm(key: BgmKey | null) {
  if (key === wanted) return
  wanted = key
  start()
}

export function configureBgm(on: boolean, vol: number) {
  const changed = on !== enabled || vol !== volume
  enabled = on
  volume = Math.max(0, Math.min(1, vol))
  if (!changed || !decks.length) return
  if (!enabled) {
    const d = decks[active]
    fadeTo(d, 0, 0.4, () => d.el.pause())
    return
  }
  start()
}

/** ユーザーの操作の中で呼ぶ（スマホは、操作があるまで音を出せない） */
export function unlockBgm() {
  if (unlocked) return
  unlocked = true
  start()
}

if (typeof document !== 'undefined') {
  // 別のアプリに切り替えたら止め、戻ったら続きから流す
  document.addEventListener('visibilitychange', () => {
    if (!decks.length) return
    const d = decks[active]
    if (document.visibilityState === 'hidden') d.el.pause()
    else if (enabled && wanted && d.key === wanted) d.el.play().catch(() => {})
  })
}
