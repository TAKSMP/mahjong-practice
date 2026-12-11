import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import './styles.css'
import './wide.css'
import './table3d.css'
import './webgl.css'
import './round-flow.css'
import './round-flow-v54.css'
import { startBoard3D } from './board3d.js'
import atlasUrl from './tile-atlas.png'

startBoard3D(atlasUrl)
import './report.css'
import './extras.css'
import './coach-screen.css'
import { setupLandscapeLock } from './orientation'
import { playSound, unlockSound } from './sound'
import { unlockBgm } from './bgm'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

// オフラインでも遊べるように（ネットにつながるときは常に最新を取得）
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  })
}

// スマホは、画面を操作するまで音を出せない。最初のタップで音を使えるようにする
document.addEventListener('pointerdown', unlockSound, { capture: true })
document.addEventListener('touchend', unlockSound, { capture: true })
document.addEventListener('keydown', unlockSound, { capture: true })
// スマホでは pointerdown は再生の許可にならないので、指を離したときに始める
for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, unlockBgm, { capture: true })

// ボタンを押したときの小さな音（牌や、牌を切る操作は、それぞれ専用の音を鳴らす）
document.addEventListener(
  'click',
  (e) => {
    const t = e.target
    // 鳴き・和了の操作ボタンは、それぞれの効果音が鳴るので決定音は鳴らさない
    if (t instanceof Element && t.closest('button, .chip, .tab, .preset, label.set-row') && !t.closest('.actions, .picker, .hand-area')) playSound('tap')
  },
  { capture: true },
)

setupLandscapeLock()
