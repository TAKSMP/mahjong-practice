// 画像ファイル（写真アプリのスクショ）を読み込んで、画素の配列にする（ブラウザ専用）
// 画像は端末の中だけで処理し、どこにも送らない。

import type { RawImage } from './image'

/** 処理に使う画像の長い辺の最大（大きすぎると遅くなるので縮小する） */
const MAX_SIDE = 1600

export interface LoadedImage {
  raw: RawImage
  /** 画面に表示するための URL（端末の中だけ） */
  url: string
}

export async function loadImageFile(file: File): Promise<LoadedImage> {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('画像を読み込めませんでした'))
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('画像を処理できませんでした')
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  return { raw: { w, h, data }, url }
}
