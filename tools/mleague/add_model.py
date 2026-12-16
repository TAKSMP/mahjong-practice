"""
CPUモデルを1人追加する（Phase 6）。牌譜の集計（analyze.py の出力）から、calibrate.py と同じ式で係数を作り、
src/engine/proProfiles.json の profiles の最後に足す。基準の平均（mean30）は今のファイルの値をそのまま使う（既存モデルの係数は変わらない）。
条件別の補正（cond）は、追加のあとに calibrate_cond.py を実行すると付く。

使い方:
  python3 -I add_model.py mleague_stats.json ../../src/engine/proProfiles.json <ID> <実名> <雀風名（匿名）> [説明]
  例: python3 -I add_model.py mleague_stats.json ../../src/engine/proProfiles.json asai_doki 浅井堂岐 先制型 "副露と門前を使い分ける。"
画像（任意）: pro-images/avatars/<ID>.webp と pro-images/cards/<ID>.webp を置く（docs/PRO_IMAGES.md）。無ければ文字アイコンで表示される。
牌譜の機会数が少ない（リーチ判断 100 回未満など）ときは追加しない（係数がほぼ 1.0 になり、雀風の差が出ないため）。
"""
import json, sys

STATS, PROF, ID, REAL, ANON = sys.argv[1:6]
NOTES = sys.argv[6] if len(sys.argv) > 6 else '牌譜の傾向から作ったゲーム用のモデル。'
K = 300
st = json.load(open(STATS))['players']
prof = json.load(open(PROF))
if any(p['id'] == ID or p['realName'] == REAL for p in prof['profiles']):
    sys.exit(f'すでにあります: {ID} / {REAL}')
if REAL not in st:
    sys.exit(f'牌譜に {REAL} さんの対局がありません')
MAP = {
    'openCall': 'callOpp', 'earlyYakuhaiCall': 'yakuhaiFirst', 'distantCall': 'distantCall', 'riichi': 'riichiChoice',
    'riskTolerance': ('pushVsRiichi.sh1', 'pushVsRiichi.sh2'), 'shantenBack': 'shantenBack', 'sevenPairsBias': 'chiitoiTenpai',
}
mean = prof['mean30']

def metric(m):
    p = st[REAL]
    ms = m if isinstance(m, tuple) else (m,)
    num = sum(p.get(x + '@all', {}).get('numerator', 0) for x in ms)
    den = sum(p.get(x + '@all', {}).get('denominator', 0) for x in ms)
    return num, den

if metric('riichiChoice')[1] < 100 or metric('callOpp')[1] < 1000:
    sys.exit(f'牌譜の機会数が足りません（リーチ判断 {metric("riichiChoice")[1]} 回・鳴ける機会 {metric("callOpp")[1]} 回）')
params, kifu = {}, {}
for key, m in MAP.items():
    num, den = metric(m)
    if not den:
        kifu[key] = None
        continue
    rate = num / den
    w = den / (den + K)
    params[key] = round(min(1.6, max(0.6, 1 + w * (rate / mean[key] - 1))), 3)
    kifu[key] = {'numerator': num, 'denominator': den, 'rate': round(rate, 4), 'mean30': mean[key], 'shrink': round(w, 3)}
    if key == 'riichi':
        params['dama'] = round(min(1.6, max(0.6, 1 + w * ((1 - rate) / mean['dama'] - 1))), 3)
g = lambda k: params.get(k, 1.0)
tags = [t for t, ok in [('副露多め', g('openCall') >= 1.15), ('門前', g('openCall') <= 0.85), ('リーチ', g('riichi') >= 1.05), ('ダマ', g('dama') >= 1.1),
                        ('押し', g('riskTolerance') >= 1.08), ('慎重', g('riskTolerance') <= 0.92), ('手組み', g('shantenBack') >= 1.15)] if ok] or ['バランス']
prof['profiles'].append({'id': ID, 'realName': REAL, 'anonName': ANON, 'designNotes': NOTES, 'tags': tags, 'params': params, 'source': 'mleague_kifu', 'kifu': kifu, 'hypotheses': None, 'cond': None})
json.dump(prof, open(PROF, 'w'), ensure_ascii=False, indent=1)
print('added', ID, REAL, tags, params)
