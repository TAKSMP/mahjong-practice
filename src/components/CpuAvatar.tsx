import { useState } from 'react'
import { PRO_IMAGES } from 'virtual:pro-images'
import { defaultAvatarById } from '../defaultAvatars'

/**
 * CPU のアイコン。プロ雀士モデルを実名表示しているときだけ、画像（AI生成のイメージ）を出す。
 * 匿名表示・標準AI・画像なしの版・読み込み失敗のときは、これまでの文字アイコンに戻す（再読み込みはしない）。
 */
export function CpuAvatar({ profileId, real, avatarId, mark, color, className = '', label }: { profileId?: string; real?: boolean; avatarId?: string; mark: string; color: string; className?: string; label: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  // 標準CPU：抽選したキャラクター／プロ雀士：その人の画像（画像入りの版だけ）
  const url = defaultAvatarById(avatarId)?.icon ?? (real && profileId ? PRO_IMAGES[profileId]?.avatar : undefined)
  if (url && failed !== url) {
    return (
      <span className={`cpu-img ${className}`} style={{ background: color }}>
        <img src={url} alt={label} decoding="async" draggable={false} onError={() => setFailed(url)} />
      </span>
    )
  }
  return (
    <span className={className} style={{ background: color }} aria-label={label} role="img">
      {mark}
    </span>
  )
}

/** 名前入りのカード画像（実名表示のときだけ）。なければ null */
export function proCardUrl(profileId: string, real: boolean): string | undefined {
  return real ? PRO_IMAGES[profileId]?.card : undefined
}
export function proAvatarUrl(profileId: string | undefined, real: boolean | undefined, avatarId?: string): string | undefined {
  return defaultAvatarById(avatarId)?.icon ?? (real && profileId ? PRO_IMAGES[profileId]?.avatar : undefined)
}
/** 画像が入った版か（一般公開の Pages 版では false） */
export const HAS_PRO_IMAGES = Object.keys(PRO_IMAGES).length > 0
