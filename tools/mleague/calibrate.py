"""
牌譜の集計（analyze.py の出力）と、公開統計（mahjong_pro_profiles_20261215.json）から、
アプリに入れる軽量なプロファイル（src/engine/proProfiles.json）を作る。

パラメータは「共通AIの判断のうち、評価が近い候補の選び方の傾向」として使う係数で、能力値や確率ではない。
  係数 = clip(1 + w × (選手の率 / 全30名の平均 - 1), 0.6, 1.6)、w = 機会数 / (機会数 + K)（少ない機会は1.0へ縮める）
同じ特徴を二重に使わないよう、1つの指標は1つの係数にだけ対応させる:
  openCall ← 鳴ける機会の鳴き率 / earlyYakuhaiCall ← 門前・役牌ポン機会のポン率 / distantCall ← 2シャンテン以上・役牌以外の鳴き率
  riichi ← 門前初テンパイのリーチ率、dama ← 同ダマ率（1−リーチ率）/ riskTolerance ← リーチを受けた打牌（現物あり）の無筋押し率（1〜2シャンテン）
  shantenBack ← シャンテン戻し率 / sevenPairsBias ← 門前初テンパイのうち七対子の割合
実行: python3 -I calibrate.py bundle.json mleague_stats.json ../../src/engine/proProfiles.json
"""
import json, sys

BUNDLE, STATS, OUT = sys.argv[1:4]
b = json.load(open(BUNDLE))
st = json.load(open(STATS))
K = 300

def metric(name, m):
    p = st['players'].get(name)
    if not p:
        return None
    if isinstance(m, tuple):  # 複数の指標を足し合わせる（押し率：1・2シャンテン）
        num = sum(p.get(x + '@all', {}).get('numerator', 0) for x in m)
        den = sum(p.get(x + '@all', {}).get('denominator', 0) for x in m)
    else:
        e = p.get(m + '@all')
        if not e:
            return None
        num, den = e['numerator'], e['denominator']
    return {'numerator': num, 'denominator': den, 'rate': (num / den) if den else None}

MAP = {
    'openCall': 'callOpp',
    'earlyYakuhaiCall': 'yakuhaiFirst',
    'distantCall': 'distantCall',
    'riichi': 'riichiChoice',
    'riskTolerance': ('pushVsRiichi.sh1', 'pushVsRiichi.sh2'),
    'shantenBack': 'shantenBack',
    'sevenPairsBias': 'chiitoiTenpai',
}
names = [p['displayName'] for p in b['profiles']]
# 30名（牌譜のある選手）の平均（機会数で重みづけ）
mean = {}
for key, m in MAP.items():
    num = den = 0
    for n in names:
        x = metric(n, m)
        if x and x['denominator']:
            num += x['numerator']
            den += x['denominator']
    mean[key] = num / den
mean['dama'] = 1 - mean['riichi']

# 雀風のタグ（絞り込み用）：較正した係数から付ける（名前の文字からは付けない）
def tags(params, hyp):
    t = []
    g = lambda k: params.get(k, 1.0)
    if g('openCall') >= 1.15: t.append('副露多め')
    if g('openCall') <= 0.85: t.append('門前')
    if g('riichi') >= 1.05: t.append('リーチ')
    if g('dama') >= 1.1: t.append('ダマ')
    if g('riskTolerance') >= 1.08: t.append('押し')
    if g('riskTolerance') <= 0.92: t.append('慎重')
    if g('handValue') > 1.0: t.append('打点')
    if g('shantenBack') >= 1.15: t.append('手組み')
    if hyp: t.append('変則')
    return t or ['バランス']

# 設計方針（データではない仮の調整）：平均打点は直接強制せず、打点重視の傾向だけを少し付ける
HAND_VALUE = {'kurosawa_saki': 1.15, 'kondo_seiichi': 1.15, 'kayomori_sayaka': 1.08, 'setokuma_naoki': 1.08}
MARKS = {}
profiles = []
for p in b['profiles']:
    name = p['displayName']
    measured = {}
    params = {}
    for key, m in MAP.items():
        x = metric(name, m)
        if not x or not x['denominator'] or x['rate'] is None:
            measured[key] = None
            continue
        w = x['denominator'] / (x['denominator'] + K)
        rel = x['rate'] / mean[key]
        params[key] = round(min(1.6, max(0.6, 1 + w * (rel - 1))), 3)
        measured[key] = {'numerator': x['numerator'], 'denominator': x['denominator'], 'rate': round(x['rate'], 4), 'mean30': round(mean[key], 4), 'shrink': round(w, 3)}
        if key == 'riichi':
            d = 1 - x['rate']
            params['dama'] = round(min(1.6, max(0.6, 1 + w * (d / mean['dama'] - 1))), 3)
    hyp = p.get('specialHypotheses') or {}
    if 'sevenPairsBias' not in params and 'sevenPairsBias' in hyp:
        params['sevenPairsBias'] = hyp['sevenPairsBias']  # 牌譜なし：仮説（未検証）
    if 'allTripletsBias' in hyp:
        params['allTripletsBias'] = hyp['allTripletsBias']
    if p['id'] in HAND_VALUE:
        params['handValue'] = HAND_VALUE[p['id']]
    profiles.append({
        'id': p['id'],
        'realName': name,
        'anonName': p['anonymousName'],
        'designNotes': p['designNotes'],
        'tags': tags(params, hyp),
        'params': params,
        'source': 'mleague_kifu' if any(v for v in measured.values()) else ('hypothesis' if hyp else 'none'),
        'kifu': measured,
        'hypotheses': hyp or None,
    })
out = {
    'schemaVersion': 2,
    'asOf': b['asOf'],
    'kifuSource': {**st['source'], 'dateRange': st['dateRange'], 'games': st['games'], 'kyoku': st['kyoku'], 'split': st['split']},
    # 第三者サイトの公開集計値（雀カク）は、アプリには同梱しない（検証用に tools 側でだけ使う）
    'method': f'係数 = clip(1 + w×(率/30名平均−1), 0.6, 1.6)、w = 機会数/(機会数+{K})。能力値・確率ではなく、共通AIの評価が近い候補の選び方の傾向。',
    'mean30': {k: round(v, 4) for k, v in mean.items()},
    'profiles': profiles,
}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
print('profiles', len(profiles), 'without kifu:', [x['realName'] for x in profiles if x['source'] != 'mleague_kifu'])
for x in profiles:
    print(x['realName'].ljust(6), x['tags'], x['params'])
