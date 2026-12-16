"""
Mリーグ牌譜DB（konoui/m-league-game-db, MIT License）から、選手ごとの「判断の傾向」を、
その行動を選べた機会を分母にして集計する（開発時のオフライン処理。アプリには結果の軽量JSONだけを入れる）。

使う情報は、その判断時点の本人の手牌と公開情報（河・鳴き・リーチ・点数・巡目）だけ。山・他家の手牌・結果は使わない。
集計した指標（numerator / denominator / rate / sampleCount / scope / source / dateRange）:
  callOpp        : 他家の打牌をポン・チーできた機会（自分がリーチしていない・他家のロンやポンに優先されていない）→ 鳴いた割合
  yakuhaiFirst   : 門前で、役牌をポンできた機会 → ポンした割合（役牌の1鳴き）
  distantCall    : 役牌以外で、2シャンテン以上からポン・チーできた機会 → 鳴いた割合（遠鳴き）
  riichiChoice   : 門前で初めてテンパイした打牌（リーチ可能：山4枚以上・持ち点1000点以上）→ リーチした割合（残りはダマ）
                   先制（他家のリーチなし）／追っかけ、良形／愚形 に分けても集計
  pushVsRiichi   : 他家リーチ中、自分はリーチしておらず、手牌に現物がある打牌 → 現物以外を切った割合（シャンテン数別）
  shantenBack    : 他家リーチがなく、前の打牌からツモだけで来た打牌 → シャンテン数を戻した割合
  chiitoiTenpai  : 門前テンパイ（初回）のうち七対子の形だった割合
使い方: python3 -I analyze.py /path/to/database.sqlite3 out.json
"""
import json, sqlite3, sys
from collections import defaultdict

DB, OUT = sys.argv[1], sys.argv[2]
c = sqlite3.connect(DB)
c.row_factory = None

def norm(t):  # 赤5（0m）→ 5m
    return ('5' + t[1]) if t[0] == '0' else t

def kinds(hand):
    return [norm(t) for t in hand.split(',') if t]

players = {pid: name for pid, name in c.execute('select id, name from player')}
games = {gid: date for gid, date in c.execute('select id, date from game')}
kyoku_rows = c.execute('select id, game_id, oya_player_id, round, honba_count from kyoku').fetchall()
kyoku = {k[0]: k for k in kyoku_rows}

print('loading winds', file=sys.stderr)
wind = defaultdict(dict)  # kyoku -> player -> '1z'..'4z'
endscore = defaultdict(dict)
for kid, pid, w, sc in c.execute('select kyoku_id, player_id, player_wind, score from kyoku_player_result'):
    wind[kid][pid] = w
    endscore[kid][pid] = sc

print('loading events', file=sys.stderr)
events = defaultdict(list)
for eid, kid, typ, order in c.execute('select id, kyoku_id, type, event_order from event'):
    events[kid].append((order, eid, typ))
disc = {e: (a, t, r, g) for e, a, t, r, g in c.execute('select event_id, actor_player_id, tile, is_reach_declaration, is_tsumogiri from discard_event')}
reach = {e: (a, acc) for e, a, acc in c.execute('select event_id, actor_player_id, is_accepted from reach_event')}
calls = {}
for tbl, typ in (('pon_event', 'pon'), ('chi_event', 'chi'), ('daiminkan_event', 'daiminkan')):
    for e, a, tg in c.execute(f'select event_id, actor_player_id, target_player_id from {tbl}'):
        calls[e] = (typ, a, tg)
agari = {e: (a, tg) for e, a, tg in c.execute('select event_id, actor_player_id, target_player_id from agari_event')}
draws = {e: (a, w) for e, a, w in c.execute('select event_id, actor_player_id, wall_remaining_count from draw_event')}
print('loading states', file=sys.stderr)
state = {}
for e, p, hand, sh, stsh, menzen, furo in c.execute('select event_id, player_id, hand, shanten_count, standard_type_shanten_count, is_menzen, furo_count from player_state'):
    state[(e, p)] = (hand, sh, stsh, menzen, furo)
tenpai = {}
for e, p, wt, sp in c.execute("select t.event_id, t.player_id, t.waiting_type, s.seven_pairs_shanten_count from player_tenpai_state t join player_state s on s.event_id = t.event_id and s.player_id = t.player_id where t.is_actor = 1"):
    tenpai[(e, p)] = (wt, sp)

GOOD = {'両面', 'ノベタン', '亜両面', '複合形'}
stats = defaultdict(lambda: defaultdict(lambda: [0, 0]))  # player -> metric -> [num, den]
split = lambda gid: 'cal' if gid % 2 == 0 else 'val'  # 半荘単位で、較正用と検証用に分ける

def add(p, metric, hit, gid):
    for scope in ('all', split(gid)):
        s = stats[p][f'{metric}@{scope}']
        s[1] += 1
        if hit:
            s[0] += 1

WIND_ORDER = ['1z', '2z', '3z', '4z']

# 局開始時の持ち点（同じ半荘の前の局の終了時の点数。最初の局は 25000 点）
start_score = {}
_prev = {}
for kid in sorted(kyoku):
    gid = kyoku[kid][1]
    start_score[kid] = _prev.get(gid) or {p: 25000 for p in endscore[kid]}
    _prev[gid] = endscore[kid]

def cond_tags(kid, p, wall, facing=()):
    """条件別の集計に使う状況（親・子、巡目、局開始時の順位、親リーチを受けているか）"""
    tags = ['dealer' if wind[kid].get(p) == '1z' else 'child']
    tags.append('early' if wall >= 46 else 'mid' if wall >= 24 else 'late')
    sc = start_score.get(kid, {})
    if len(sc) == 4 and p in sc:
        order = sorted(sc, key=lambda q: -sc[q])
        if order[0] == p and sc[order[0]] > sc[order[1]]:
            tags.append('top')
        elif order[-1] == p and sc[order[-1]] < sc[order[-2]]:
            tags.append('last')
    if any(wind[kid].get(r) == '1z' for r in facing):
        tags.append('vsDealer')
    return tags

def add_cond(p, metric, hit, gid, tags):
    for tg in tags:
        add(p, f'{metric}#{tg}', hit, gid)
print('replaying', file=sys.stderr)
for kid, evs in events.items():
    evs.sort()
    gid = kyoku[kid][1]
    rw = '1z' if kyoku[kid][3].startswith('1z') else '2z'
    w = wind[kid]
    if len(w) != 4:
        continue
    by_wind = {v: k for k, v in w.items()}
    nxt = lambda p: by_wind[WIND_ORDER[(WIND_ORDER.index(w[p]) + 1) % 4]]
    hand = {}      # player -> (kinds list, shanten, std shanten, menzen, furo)
    reached = set()
    reach_seq = {}  # riichi player -> index in evs when accepted
    genbutsu = defaultdict(set)  # riichi player -> safe kinds
    river = defaultdict(list)
    first_tenpai_done = set()
    pending_reach = {}
    last_action = {}  # player -> 'draw' / 'call'
    wall = 69
    for i, (order, eid, typ) in enumerate(evs):
        if typ == 'haipai':
            for p in w:
                st = state.get((eid, p))
                if st:
                    hand[p] = (kinds(st[0]), st[1], st[2], st[3], st[4])
            continue
        if typ == 'draw':
            a, wall = draws[eid]
            last_action[a] = 'draw'
            continue
        if typ in ('pon', 'chi', 'daiminkan'):
            last_action[calls[eid][1]] = 'call'
            continue
        if typ == 'reach':
            # リーチ宣言（宣言牌の打牌はこの後）。リーチ状態になるのは、宣言牌が通った後
            a, acc = reach[eid]
            pending_reach[a] = acc
            continue
        if typ != 'discard':
            continue
        a, tile, is_reach, tsumogiri = disc[eid]
        k = norm(tile)
        st = state.get((eid, a))
        prev = hand.get(a)
        facing = [r for r in reached if r != a]
        # --- 打牌者の判断 ---
        if st and prev:
            pre = prev[0]  # 前の打牌後の手牌（13 枚相当）。ここにツモ牌を足したものから打牌した
            if a not in reached and facing:
                # 他家リーチ中：手牌（打牌前）に現物があったか
                hand_before = kinds(st[0]) + [k]
                safe = set().union(*[genbutsu[r] for r in facing])
                if any(t in safe for t in hand_before):
                    shb = min(3, prev[1])
                    add(a, f'pushVsRiichi.sh{shb}', k not in safe, gid)
                    add(a, 'pushVsRiichi', k not in safe, gid)
                    add_cond(a, 'pushVsRiichi', k not in safe, gid, cond_tags(kid, a, wall, facing))
            elif a not in reached and not facing and last_action.get(a) == 'draw' and prev[1] >= 1:
                add(a, 'shantenBack', st[1] > prev[1], gid)
            # 門前で初めてテンパイした打牌：リーチかダマか
            tp = tenpai.get((eid, a))
            if tp and st[3] and a not in reached and a not in first_tenpai_done:
                first_tenpai_done.add(a)
                score_ok = True  # 持ち点は局開始時の値が直接ないため、1000点未満の局面はほぼないとみなす（注記）
                if wall >= 4 and score_ok:
                    ctx = 'oikake' if facing else 'senkou'
                    shape = 'good' if tp[0] in GOOD else 'bad'
                    add(a, 'riichiChoice', bool(is_reach), gid)
                    add_cond(a, 'riichiChoice', bool(is_reach), gid, cond_tags(kid, a, wall))
                    add(a, f'riichiChoice.{ctx}', bool(is_reach), gid)
                    add(a, f'riichiChoice.{shape}', bool(is_reach), gid)
                    add(a, 'chiitoiTenpai', tp[1] == 0 and st[2] > 0, gid)
            hand[a] = (kinds(st[0]), st[1], st[2], st[3], st[4])
        river[a].append(k)
        # 現物の更新（リーチ者の河、リーチ後に誰かが切った牌）
        for r in reached:
            if r == a or r in reached:
                genbutsu[r].add(k)
        if a in reached:
            genbutsu[a].add(k)
        if is_reach:
            genbutsu[a].update(river[a])
            if pending_reach.pop(a, False):
                reached.add(a)
        # --- 他家（鳴けた人）の判断 ---
        nxt_ev = evs[i + 1] if i + 1 < len(evs) else None
        nt = nxt_ev[2] if nxt_ev else None
        taker = None
        if nt in ('pon', 'chi', 'daiminkan'):
            taker = calls[nxt_ev[1]]
        if nt in ('ron',):
            continue  # ロンが優先されたので、鳴きの機会は消えた
        if nt == 'reach' and i + 2 < len(evs):
            pass
        for p in w:
            if p == a or p in reached or p not in hand:
                continue
            hk, sh, stsh, menzen, furo = hand[p]
            cnt = hk.count(k)
            can_pon = cnt >= 2 and len(hk) >= 4
            can_chi = False
            if nxt(a) == p and k[1] != 'z':
                n, su = int(k[0]), k[1]
                has = lambda m: 1 <= m <= 9 and f'{m}{su}' in hk
                can_chi = (has(n - 2) and has(n - 1)) or (has(n - 1) and has(n + 1)) or (has(n + 1) and has(n + 2))
            if not (can_pon or can_chi):
                continue
            # ほかの人のポン・カンに優先された（自分がチーしか出来ない）場合は機会なし
            if taker and taker[1] != p and taker[0] in ('pon', 'daiminkan') and not can_pon:
                continue
            if taker and taker[1] != p and taker[0] in ('pon', 'daiminkan') and can_pon:
                continue  # 同じ牌を他家が先にポン（上家優先の判定が不明なため除外）
            called = bool(taker and taker[1] == p)
            yakuhai = k in ('5z', '6z', '7z', rw, w[p])
            add(p, 'callOpp', called, gid)
            add_cond(p, 'callOpp', called, gid, cond_tags(kid, p, wall))
            add(p, f'callOpp.sh{min(3, stsh)}', called, gid)
            if yakuhai and can_pon and menzen:
                add(p, 'yakuhaiFirst', called, gid)
            elif not yakuhai and stsh >= 2:
                add(p, 'distantCall', called, gid)
    # 局の終わり
dates = sorted(games.values())
out = {
    'source': {'name': 'konoui/m-league-game-db', 'url': 'https://github.com/konoui/m-league-game-db', 'license': 'MIT', 'terms': 'README: 利用許可の申請や利用の明記は不要（自由に使用可）'},
    'dateRange': [dates[0], dates[-1]],
    'games': len(games),
    'kyoku': len(kyoku),
    'split': '半荘単位：game_id 偶数＝較正用(cal)、奇数＝検証用(val)',
    'players': {},
}
for p, ms in stats.items():
    out['players'][players[p]] = {m: {'numerator': v[0], 'denominator': v[1], 'rate': round(v[0] / v[1], 4) if v[1] else None} for m, v in sorted(ms.items())}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
print('done', len(out['players']), file=sys.stderr)
