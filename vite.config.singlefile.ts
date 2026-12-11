import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// スマホ配布用: すべてを1つのHTMLファイルにまとめてビルドする設定。
// 更新直後にキャッシュの食い違いで「真っ白」になるのを防ぐ。
export default defineConfig({
  base: './',
  // BGM は埋め込まず、GitHub Pages のファイルを読み込む
  publicDir: false,
  define: { 'import.meta.env.VITE_BGM_BASE': JSON.stringify('https://taksmp.github.io/mahjong-practice/bgm/') },
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: 'dist-single',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
  },
})
