import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  // プロ雀士の画像は VITE_PRO_IMAGES=1 のときだけ入れる（一般公開の Pages には載せない）
  resolve: { alias: { 'virtual:pro-images': (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VITE_PRO_IMAGES === '1' ? '/src/proImages.full.ts' : '/src/proImages.empty.ts' } },
  plugins: [react()],
  server: { host: true, port: 5173 },
})
