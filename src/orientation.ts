// 起動したら横画面に固定する。
// ・インストールしたアプリ（PWA）やAndroidでは、画面の向きを横にロックできる。
// ・ブラウザのタブでは、ロックに全画面表示が必要なため、最初のタッチで全画面にしてからロックする。
// ・iPhoneのSafariは、向きのロック自体に対応していない（縦のときは「横画面にしてください」の案内を出す）。

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> }

const orientation = (): LockableOrientation | undefined => (typeof screen !== 'undefined' ? (screen.orientation as LockableOrientation | undefined) : undefined)

const isTouchPhone = () => window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true

/** 横向きにロックを試みる。成功したら true */
export async function lockLandscape(): Promise<boolean> {
  const o = orientation()
  if (!o || typeof o.lock !== 'function') return false
  try {
    await o.lock('landscape')
    return true
  } catch {
    return false
  }
}

/** 起動時の設定。タブでロックできなければ、最初のタッチで全画面にしてからロックする */
export function setupLandscapeLock(): void {
  if (typeof window === 'undefined' || !isTouchPhone()) return
  void lockLandscape().then((ok) => {
    if (ok || isStandalone()) return
    const retry = async () => {
      const el = document.documentElement
      try {
        if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
      } catch {
        /* 全画面にできない端末では、案内の表示だけにする */
      }
      if (await lockLandscape()) {
        window.removeEventListener('pointerdown', retry)
      }
    }
    window.addEventListener('pointerdown', retry, { passive: true })
  })
  // 全画面を抜けたり、タブに戻ったりして、ロックが外れたときにかけ直す
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void lockLandscape()
  })
}
