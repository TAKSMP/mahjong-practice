"""
条件別の傾向（親・子、巡目、局開始時の順位、親リーチを受けたとき）を、雀風の補正係数にする（開発時のオフライン処理）。
補正 = clip(1 + w×(本人の条件比 / 全員の条件比 − 1), 0.8, 1.25)、w = 機会数/(機会数+300)
  本人の条件比 = その条件での率 / 本人の全体の率、全員の条件比 = 全員をまとめた同じ比
信頼性の確認：半荘を較正用（偶数）と検証用（奇数）に分け、選手ごとの「条件による差」が両方で同じ向きに出るか（相関）を見る。
相関が 0.3 未満、または比べられた選手が30人未満の条件は、個人差が測れていないとみなして補正しない（1.0）。
使い方: python3 -I calibrate_cond.py mleague_stats.json ../../src/engine/proProfiles.json
"""
import json, sys, math
STATS, PROF = sys.argv[1], sys.argv[2]
st = json.load(open(STATS))['players']
prof = json.load(open(PROF))
METRICS = {'callOpp': 'call', 'riichiChoice': 'riichi', 'pushVsRiichi': 'push'}
TAGS = ['dealer', 'child', 'early', 'mid', 'late', 'top', 'last', 'vsDealer']
K = 300

def get(p, key, scope):
    v = st.get(p, {}).get(f'{key}@{scope}')
    return (v['numerator'], v['denominator']) if v else (0, 0)

def pooled(key, scope):
    n = d = 0
    for p in st:
        a, b = get(p, key, scope); n += a; d += b
    return n / d if d else None

def ratio_dev(p, m, tg, scope):
    a, b = get(p, f'{m}#{tg}', scope); A, B = get(p, m, scope)
    if b < 60 or not A or not B or not a and not b: return None, b
    pr = (a / b) / (A / B)
    pop = pooled(f'{m}#{tg}', scope) / pooled(m, scope)
    return pr / pop - 1, b

def corr(xs, ys):
    n = len(xs)
    if n < 8: return None
    mx, my = sum(xs) / n, sum(ys) / n
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs)); sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy) if sx and sy else None

reliab = {}
for m in METRICS:
    for tg in TAGS:
        if m != 'pushVsRiichi' and tg == 'vsDealer': continue
        xs, ys = [], []
        for p in st:
            c, _ = ratio_dev(p, m, tg, 'cal'); v, _ = ratio_dev(p, m, tg, 'val')
            if c is not None and v is not None: xs.append(c); ys.append(v)
        r = corr(xs, ys)
        reliab[f'{m}#{tg}'] = {'players': len(xs), 'corr': None if r is None else round(r, 3)}
        print(f'{m:13s} {tg:9s} players={len(xs):2d} corr={r if r is None else round(r,3)}', file=sys.stderr)

for pr in prof['profiles']:
    name = pr['realName']
    if name not in st:
        pr['cond'] = None; continue
    cond = {}
    for m, short in METRICS.items():
        row = {}
        for tg in TAGS:
            rel = reliab.get(f'{m}#{tg}')
            if not rel or rel['corr'] is None or rel['corr'] < 0.3 or rel['players'] < 30: continue
            dev, n = ratio_dev(name, m, tg, 'all')
            if dev is None: continue
            w = n / (n + K)
            row[tg] = round(max(0.8, min(1.25, 1 + w * dev)), 3)
        row = {k: v for k, v in row.items() if abs(v - 1) >= 0.01}
        if row: cond[short] = row
    pr['cond'] = cond or None
prof['condMethod'] = '条件別補正 = clip(1 + w×(本人の条件比/全員の条件比 − 1), 0.8, 1.25)、w = 機会数/(機会数+300)。半荘を較正用・検証用に分けた相関が0.3未満、または比べられた選手が30人未満の条件は補正しない。'
prof['condReliability'] = reliab
json.dump(prof, open(PROF, 'w'), ensure_ascii=False, indent=1)
print('profiles with cond:', sum(1 for p in prof['profiles'] if p.get('cond')), file=sys.stderr)
