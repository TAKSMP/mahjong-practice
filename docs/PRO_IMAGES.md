# プロ雀士モデルの画像

- 画像は AI 生成のイメージで、本人の公式写真ではない。本人の公認・協力を示すものではない。
- 2026-12-16：オーナーの判断で、一般公開の GitHub Pages にも載せる設定にした（`pro-images/` をリポジトリに入れ、Pages のビルドで `VITE_PRO_IMAGES=1`）。
- 画像入りの単体HTMLを作るとき：
  1. 素材 ZIP の `assets/cpu/avatars/` と `assets/cpu/cards/` を、`pro-images/avatars/` と `pro-images/cards/` に置く（ファイル名＝プロフィール ID）。
  2. `VITE_PRO_IMAGES=1 npx vite build --config vite.config.singlefile.ts --outDir dist-img`
- 画像は「プロ雀士名で表示」が ON のときだけ出る。匿名表示・標準AI・画像なしの版・読み込み失敗のときは、文字アイコンに戻る。
- 許諾が確認できて Pages にも載せる場合は、`.github/workflows` のビルドに `VITE_PRO_IMAGES=1` を付け、`pro-images/` をリポジトリに入れる。
