// プロ雀士モデルの画像（AI生成のイメージ。本人の公式写真ではない）。
// 一般公開の GitHub Pages には載せない：VITE_PRO_IMAGES=1 でビルドしたときだけ、この読み込みを使う（vite.config の別名で切り替え）。
// 画像は pro-images/（リポジトリには入れない）に置く。ファイル名はプロフィール ID と同じ（cpu_icon_manifest.json で照合済み）。
const avatars = import.meta.glob('../pro-images/avatars/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>
const cards = import.meta.glob('../pro-images/cards/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>

const idOf = (path: string) => path.split('/').pop()!.replace(/\.webp$/, '')

export const PRO_IMAGES: Record<string, { avatar?: string; card?: string }> = {}
for (const [path, url] of Object.entries(avatars)) (PRO_IMAGES[idOf(path)] ??= {}).avatar = url
for (const [path, url] of Object.entries(cards)) (PRO_IMAGES[idOf(path)] ??= {}).card = url
