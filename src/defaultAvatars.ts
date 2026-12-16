// 標準CPU（キャラ特性なし）の見た目：オリジナルキャラクター（AI生成のゲーム用イメージ）
// ・default_cpu_avatars.json に1件足し、icons/ に画像を置くだけで、抽選の対象が増える
// ・見た目だけの抽選。対局の乱数（配牌・山）や AI の判断には一切使わない（Math.random を使い、対局の rng とは別）
// ・ID はプロ雀士の ID と別の名前空間（"cpu_01" など）
import DATA from './assets/cpu-default/default_cpu_avatars.json'

const ICONS = import.meta.glob('./assets/cpu-default/icons/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>

export interface DefaultAvatar {
  id: string
  name: string
  icon?: string
}

export const DEFAULT_AVATARS: DefaultAvatar[] = (DATA as { characters: { id: string; name: string; icon: string }[] }).characters.map((c) => ({
  id: c.id,
  name: c.name,
  icon: ICONS[`./assets/cpu-default/icons/${c.icon.split('/').pop()}`],
}))

export function defaultAvatarById(id: string | undefined): DefaultAvatar | undefined {
  return id ? DEFAULT_AVATARS.find((a) => a.id === id) : undefined
}

/** 10種をシャッフルして、必要な人数分を重複なしで取り出す（1対局に1回） */
export function drawAvatars(n: number, rnd: () => number = Math.random): string[] {
  const ids = DEFAULT_AVATARS.map((a) => a.id)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  return ids.slice(0, n)
}
