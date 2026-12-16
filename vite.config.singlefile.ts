import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// スマホ配布用: すべてを1つのHTMLファイルにまとめてビルドする設定。
// 更新直後にキャッシュの食い違いで「真っ白」になるのを防ぐ。
export default defineConfig({
  base: './',
  // プロ雀士の画像は VITE_PRO_IMAGES=1 のときだけ入れる（一般公開の Pages には載せない）
  resolve: { alias: { 'virtual:pro-images': (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VITE_PRO_IMAGES === '1' ? '/src/proImages.full.ts' : '/src/proImages.empty.ts' } },
  // BGM は埋め込まず、public/bgm/ のファイルを GitHub Pages から読み込む
  // （Pages はこの dist-single を公開しているので、public/ の中身も一緒に置く）
  define: { 'import.meta.env.VITE_BGM_BASE': JSON.stringify('https://taksmp.github.io/mahjong-practice/bgm/') },
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: 'dist-single',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
  },
})
