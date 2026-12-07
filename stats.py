"""Statystyki do zakladki Statystyki: zebrane dane, kupony, trafnosc typow i zrodel."""
import json
from collections import Counter, defaultdict

import ako
from collect import DATA

RESULTS = ("1", "X", "2")


def collected(db):
    one = lambda q: db.execute(q).fetchone()[0]
    return dict(
        since=one("SELECT MIN(ts) FROM sts_odds"), runs=one("SELECT COUNT(DISTINCT ts) FROM sts_odds"),
        matches=one("SELECT COUNT(*) FROM matches"), odds=one("SELECT COUNT(*) FROM sts_odds"),
        market=one("SELECT COUNT(*) FROM odds"), prosoccer=one("SELECT COUNT(*) FROM prosoccer"),
        zulubet=one("SELECT COUNT(*) FROM forecasts WHERE source = 'zulubet'"),
        statarea=one("SELECT COUNT(*) FROM forecasts WHERE source = 'statarea'"),
        inspiracje=one("SELECT COUNT(*) FROM inspiracje_coupons"), inspiracje_legs=one("SELECT COUNT(*) FROM inspiracje_legs"),
        scores=len(ako.load_scores(db)), mb=(DATA / "akubetlab.db").stat().st_size / 1e6 if (DATA / "akubetlab.db").exists() else 0)


def coupons(db, scores):
    """Wiersz na tryb i sposob wyboru. Bilans i zwrot licza tylko rozliczone kupony."""
    out = {}
    for mode, style, stake, odds, p, legs, won, paid in db.execute("SELECT mode, style, stake, odds, p, legs, won, paid FROM coupons"):
        kind = "automat" if mode == "symulator" else "recznie" if style == "wlasny" else "propozycja"
        s = out.setdefault((mode, kind), dict(mode=mode, kind=kind, count=0, staked=0, open=0, open_stake=0, open_win=0,
                                              settled=0, won=0, won_expected=0, settled_stake=0, paid=0, near=0))
        s["count"] += 1
        s["staked"] += stake
        if won is None:
            s["open"] += 1
            s["open_stake"] += stake
            s["open_win"] += ako.payout(odds, stake)
            continue
        s["settled"] += 1
        s["won"] += won
        s["won_expected"] += p
        s["settled_stake"] += stake
        s["paid"] += paid
        hits = [outcome(x["market"], x["pick"], scores.get(x["match"])) for x in json.loads(legs)]
        s["near"] += None not in hits and hits.count(False) == 1  # zabraklo jednego typu
    return [out[k] for k in sorted(out, key=lambda k: (("online", "offline", "symulator").index(k[0]), k[1] != "recznie"))]


def outcome(market, pick, score):
    return ako.hit(market, pick, *map(int, score.split("-"))) if score else None


def picks(db, scores):
    """Trafnosc naszych typow. Ten sam typ na kilku kuponach liczy sie raz, z pierwszego kuponu."""
    seen = {}
    for legs, in db.execute("SELECT legs FROM coupons ORDER BY id"):
        for x in json.loads(legs):
            seen.setdefault((x["match"], x["market"], x["pick"]), x)

    def row(name, xs):
        done = [(x, h) for x in xs if (h := outcome(x["market"], x["pick"], scores.get(x["match"]))) is not None]
        return dict(name=name, count=len(xs), done=len(done), hit=sum(h for _, h in done), expected=sum(x["p"] for x, _ in done))

    xs, markets = list(seen.values()), defaultdict(list)
    for x in xs:
        markets[x["market"]].append(x)
    votes = [row(v, [x for x in xs if v in x["za"]]) for v in ("ProSoccer", "Inspiracje", "cena")]
    votes += [row("bez poparcia", [x for x in xs if not x["za"]]), row("ze sprzeciwem", [x for x in xs if x["przeciw"]])]
    return dict(all=row("wszystkie", xs), votes=votes, markets=sorted((row(k, v) for k, v in markets.items()), key=lambda r: -r["count"]))


def sources(db, scores):
    """Faworyt zrodla na wynik meczu (1, X albo 2) obok faworyta kursow STS, zawsze na tych samych meczach.
    Liczymy tylko prognozy i kursy sprzed meczu."""
    best = lambda ps: max(zip(ps, RESULTS))[1] if None not in ps else None
    tips = {"ProSoccer": {m: best(ps) for m, *ps in db.execute(
        "SELECT match_id, p1, px, p2 FROM prosoccer WHERE match_id IS NOT NULL AND ts < kickoff")}}
    for name in ("Zulubet", "Statarea"):
        tips[name] = {m: best(ps) for m, *ps in db.execute("SELECT match_id, p1, px, p2 FROM forecasts WHERE source = ?", (name.lower(),))}
    played = defaultdict(Counter)
    for m, pick, n in db.execute("""SELECT match_id, pick, COUNT(DISTINCT number) FROM inspiracje_legs
            WHERE market = 'Mecz' AND match_id IS NOT NULL GROUP BY match_id, pick"""):
        if pick in RESULTS:
            played[m][pick] = n
    tips["Inspiracje"] = {}
    for m, c in played.items():
        top = c.most_common(2)
        if len(top) == 1 or top[0][1] > top[1][1]:  # remis glosow to brak zdania
            tips["Inspiracje"][m] = top[0][0]
    odds = defaultdict(dict)
    for m, pick, price in db.execute("""SELECT s.match_id, s.pick, s.odds FROM sts_odds s
            JOIN (SELECT o.match_id, MAX(o.ts) AS ts FROM sts_odds o JOIN matches m ON m.id = o.match_id
                  WHERE o.market = 'Mecz' AND o.ts < m.kickoff GROUP BY o.match_id) l ON l.match_id = s.match_id AND l.ts = s.ts
            WHERE s.market = 'Mecz'"""):
        odds[m][pick] = price
    sts = {m: min(x, key=x.get) for m, x in odds.items() if len(x) == 3}
    out = []
    for name, t in tips.items():
        both = [m for m in t if t[m] and m in sts]
        done = [m for m in both if m in scores]
        out.append(dict(name=name, count=len(both), same=sum(t[m] == sts[m] for m in both), done=len(done),
                        hit=sum(outcome("Mecz", t[m], scores[m]) for m in done),
                        sts=sum(outcome("Mecz", sts[m], scores[m]) for m in done)))
    return out


def everything(db):
    scores = ako.load_scores(db)
    return dict(collected=collected(db), coupons=coupons(db, scores), picks=picks(db, scores), sources=sources(db, scores))
