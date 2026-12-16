# CPUモデルの追加（Phase 6）

雀風のモデルは `src/engine/proProfiles.json` で一元管理しています。ここに1件足すだけで、次の全部に反映されます。

- CPU設定画面の選択肢・カード（タグ・傾向の棒・条件別の傾向）
- AIの判断
- AI思考モニターの雀風別比較
- CPU戦績・雀風の調整

## 牌譜（Mリーグ牌譜DB）から追加する
```
cd tools/mleague
python3 -I analyze.py database.sqlite3 mleague_stats.json            # 集計（DB は README の手順で取得）
python3 -I add_model.py mleague_stats.json ../../src/engine/proProfiles.json <ID> <実名> <雀風名> "<説明>"
python3 -I calibrate_cond.py mleague_stats.json ../../src/engine/proProfiles.json   # 条件別の補正を付け直す
npm test
```
- 係数は既存のモデルと同じ式で作り、基準の平均（mean30）は変えません。そのため、既存モデルの係数は変わりません。
- 牌譜の機会数が少ない人は追加しません（リーチ判断100回未満、または鳴ける機会1000回未満）。係数がほぼ1.0になり、雀風の差が出ないためです。
- 2026-12-16 の時点では、DB に対局がありモデル未作成の人が26名います。オーナーの判断で、今回は追加していません。

## 画像（任意）
- `pro-images/avatars/<ID>.webp` と `pro-images/cards/<ID>.webp` を置きます（docs/PRO_IMAGES.md）。
- 画像が無いモデルは、文字アイコン（名前の1文字）で表示されます。

## 牌譜の無いモデル
- `source: "hypothesis"` とし、`params` を手で書きます（例：土田浩翔モデル）。
- 実測値を装った数値は作りません。
