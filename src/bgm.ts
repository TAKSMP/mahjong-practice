// BGM：場面ごとの曲をループ再生し、場面が変わったらフェードで切り替える。
// 効果音と同じ Web Audio（AudioContext）で鳴らす。ファイルを読み込んで音のデータに変換し、
// 音源ノードでループ再生する（『ちょうむしポイント』と同じ方式。スマホでも確実に鳴り、つなぎ目も途切れない）。
// ・曲は public/bgm/ に置き、必要になった曲だけ読み込む。
// ・単体HTML版は、GitHub Pages に置いた同じファイルを読み込む（埋め込むと数十MBになるため）。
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
const FADE = 0.7
/** 設定の音量 100 のときの大きさ（効果音より控えめに） */
const MAX_GAIN = 0.75
/** 変換した音のデータは大きいので、手元に残すのは最近の数曲だけ */
const KEEP_DECODED = 3
/** 対局中に切り替わる曲は、先に読み込んでおく（変換は鳴らすときに行う） */
const GAME_KEYS: BgmKey[] = ['normal-child', 'normal-dealer', 'riichi-other', 'riichi-self', 'riichi-both', 'haitei', 'all-last', 'score']

let master: GainNode | null = null
let wanted: BgmKey | null = null
let current: { key: BgmKey; src: AudioBufferSourceNode; gain: GainNode } | null = null
let enabled = true
let volume = 0.7
let unlocked = false
const raw = new Map<BgmKey, Promise<ArrayBuffer | null>>()
const decoded = new Map<BgmKey, AudioBuffer>()
const decoding = new Map<BgmKey, Promise<AudioBuffer | null>>()

declare global {
  interface Window {
    /** テスト・確認用：鳴らしたいBGMと、実際に鳴っているBGM */
    __bgm?: BgmKey | null
    __bgmPlaying?: BgmKey | null
    __bgmState?: () => unknown
  }
}

const level = () => (enabled ? volume * MAX_GAIN : 0)

function ctxReady(): AudioContext | null {
  const c = audioContext()
  if (!c) return null
  if (!master) {
    master = c.createGain()
    master.gain.value = level()
    master.connect(c.destination)
  }
  return c
}

function fetchRaw(key: BgmKey): Promise<ArrayBuffer | null> {
  let p = raw.get(key)
  if (!p) {
    p = fetch(`${BASE}${key}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null)
      .then((ab) => {
        if (!ab) raw.delete(key)
        return ab
      })
    raw.set(key, p)
  }
  return p
}

function decode(key: BgmKey): Promise<AudioBuffer | null> {
  const hit = decoded.get(key)
  if (hit) return Promise.resolve(hit)
  let p = decoding.get(key)
  if (!p) {
    const c = ctxReady()
    if (!c) return Promise.resolve(null)
    p = fetchRaw(key)
      .then((ab) => {
        if (!ab) return null
        // 変換すると元のデータは使えなくなるので、写しを渡す（もう一度鳴らすときに読み込み直さない）
        const copy = ab.slice(0)
        return new Promise<AudioBuffer>((res, rej) => c.decodeAudioData(copy, res, rej))
      })
      .then((b) => {
        decoding.delete(key)
        if (b) {
          decoded.set(key, b)
          // 古い曲のデータを捨てる（鳴っている曲と、鳴らしたい曲は残す）
          for (const k of decoded.keys()) {
            if (decoded.size <= KEEP_DECODED) break
            if (k !== key && k !== current?.key && k !== wanted) decoded.delete(k)
          }
        }
        return b
      })
      .catch(() => {
        decoding.delete(key)
        return null
      })
    decoding.set(key, p)
  }
  return p
}

/** エンコーダーが前後に入れる無音を除いて、ループのつなぎ目を途切れさせない */
function loopPoints(b: AudioBuffer): [number, number] {
  const d = b.getChannelData(0)
  const th = 1e-4
  let s = 0
  while (s < d.length && Math.abs(d[s]) < th) s++
  let e = d.length - 1
  while (e > s && Math.abs(d[e]) < th) e--
  if (e - s < b.sampleRate) return [0, b.duration]
  return [s / b.sampleRate, (e + 1) / b.sampleRate]
}

function stopCurrent(sec = FADE) {
  const c = audioContext()
  if (!current || !c) return
  const old = current
  current = null
  window.__bgmPlaying = null
  const t = c.currentTime
  old.gain.gain.cancelScheduledValues(t)
  old.gain.gain.setValueAtTime(old.gain.gain.value, t)
  old.gain.gain.linearRampToValueAtTime(0, t + sec)
  try {
    old.src.stop(t + sec + 0.05)
  } catch {
    /* すでに止まっている */
  }
}

async function apply() {
  window.__bgm = wanted
  if (!unlocked) return
  const c = ctxReady()
  if (!c || !master) return
  const key = enabled ? wanted : null
  if (current?.key === key) return
  stopCurrent()
  if (!key) return
  const buf = await decode(key)
  // 読み込みのあいだに場面が変わったら、何もしない
  if (!buf || (enabled ? wanted : null) !== key || current) return
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = true
  const [ls, le] = loopPoints(buf)
  src.loopStart = ls
  src.loopEnd = le
  const gain = c.createGain()
  const t = c.currentTime
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(1, t + FADE)
  src.connect(gain).connect(master)
  src.start(t, ls)
  current = { key, src, gain }
  window.__bgmPlaying = key
}

/** 場面のBGMを指定する（同じ曲なら、そのまま続きを流す。null で止める） */
export function setBgm(key: BgmKey | null) {
  if (key === wanted) return
  wanted = key
  if (key && GAME_KEYS.includes(key) && unlocked) for (const k of GAME_KEYS) void fetchRaw(k)
  void apply()
}

export function configureBgm(on: boolean, vol: number) {
  enabled = on
  volume = Math.max(0, Math.min(1, vol))
  const c = audioContext()
  if (master && c) master.gain.setTargetAtTime(level(), c.currentTime, 0.08)
  void apply()
}

/** 最初の操作の中で呼ぶ（スマホは、操作があるまで音を出せない） */
export function unlockBgm() {
  const c = ctxReady()
  if (!c) return
  if (c.state === 'suspended' && document.visibilityState === 'visible') void c.resume()
  if (unlocked) return
  unlocked = true
  // iPhone：1サンプルの無音を鳴らして、出力を確実に有効にする
  try {
    const s = c.createBufferSource()
    s.buffer = c.createBuffer(1, 1, 22050)
    s.connect(c.destination)
    s.start(0)
  } catch {
    /* 無視 */
  }
  void apply()
}

if (typeof window !== 'undefined') {
  window.__bgmState = () => ({ state: audioContext()?.state, wanted, playing: current?.key ?? null, decoded: [...decoded.keys()], enabled, volume })
}

if (typeof document !== 'undefined') {
  // 別のアプリに切り替えたら止め、戻ったら続きから流す
  document.addEventListener('visibilitychange', () => {
    const c = audioContext()
    if (!c || !unlocked) return
    if (document.visibilityState === 'hidden') void c.suspend()
    else void c.resume()
  })
}
