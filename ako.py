"""Sklada AKO z typow, ktore sa prawdopodobne i maja poparcie zrodel. Kurs laczny jest wynikiem, nie celem.

python ako.py                      najpewniejsze typy i 3 kupony: rozsadny, odwazny, tasiemiec
python ako.py --stawka 5
python ako.py --symuluj            kupony symulatora na najblizsza dobe; to samo robi kazda zbiorka danych
python ako.py --rozlicz            rozlicza zapisane kupony i pokazuje bilans
"""
import argparse
import json
import math
import sys
from collections import namedtuple
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from collect import UTC, connect, iso, load_settings

MAX_AGE_H = 12
MIN_ODDS, MIN_P = 1.30, 0.60   # nizszy kurs za malo wnosi w stosunku do marzy (PLAN.md)
PS_YES, PS_YES_DC = 0.60, 0.75 # od tylu ProSoccer popiera typ; podwojna szansa to suma dwoch wynikow, wiec wyzej
PS_NO = 0.15                   # sprzeciwia sie, gdy daje 15 pkt mniej niz kursy
ZULU_NO = 0.50                 # sprzeciw Zulubet: daje mniej, choc kursy daja MIN_P (PLAN.md); sprawdzone tylko na rynku Mecz
INSPIRACJE_YES = 2                 # tyle kuponow z Inspiracji to poparcie
MIN_VOTES = 2                  # tyle zrodel musi byc za
SIM_WINDOW = timedelta(hours=24)  # okno doby: inaczej kolejne dni graja te same mecze
SIZES = {"rozsadny": 8, "odwazny": 12, "tasiemiec": 30}
STRATEGIES = [k + suffix for k in SIZES for suffix in ("", " bez zrodel")] + ["popularne w inspiracjach"]

Leg = namedtuple("Leg", "match league kickoff name market pick odds p ps value src inspiracje za przeciw zulu ts first", defaults=(None, None, None))  # ts: kiedy kurs pobrano z STS, first: pierwszy znany kurs

SCHEMA = """CREATE TABLE IF NOT EXISTS coupons(
  id INTEGER PRIMARY KEY, ts TEXT, style TEXT, target REAL, stake REAL, odds REAL, p REAL,
  legs TEXT, won INTEGER, paid REAL, mode TEXT NOT NULL DEFAULT 'offline')"""


def prepare(db):
    db.execute(SCHEMA)
    if "mode" not in {x[1] for x in db.execute("PRAGMA table_info(coupons)")}:  # baza sprzed podzialu na online i offline
        db.execute("ALTER TABLE coupons ADD COLUMN mode TEXT NOT NULL DEFAULT 'offline'")


def fair(odds):
    """Szanse bez marzy metoda potegowa: suma (1/kurs)^k = 1. Wersja na tablicach, do badan, jest w backtest.py."""
    q, lo, hi = [1 / x for x in odds], 0.5, 3.0
    for _ in range(50):
        k = (lo + hi) / 2
        lo, hi = (k, hi) if sum(x ** k for x in q) > 1 else (lo, k)
    p = [x ** ((lo + hi) / 2) for x in q]
    return [x / sum(p) for x in p]


def payout(odds, stake):
    """Wyplata po podatku 12% od stawki i 10% od wygranej powyzej 2280 zl."""
    win = stake * 0.88 * odds
    return win * 0.9 if win > 2280 else win


def hit(market, pick, h, a):
    """Czy typ wchodzi przy wyniku h:a po 90 minutach."""
    if market in ("Mecz", "Podwójna szansa"):
        return ("1" if h > a else "X" if h == a else "2") in pick
    if market == "Obie drużyny - strzelą gola":
        return (h > 0 and a > 0) == (pick == "tak")
    goals = h + a if market == "Liczba goli" else {"1": h, "2": a}[market[0]]
    if market.endswith("strzeli gola"):
        return (goals > 0) == (pick == "tak")
    if not market.endswith("iczba goli"):
        raise ValueError(f"nieznany rynek: {market}")
    return goals > float(pick[1:]) if pick[0] == "+" else goals < float(pick[1:])


def chances(lines, mkt):
    """{(rynek, typ): (szansa bez marzy, zrodlo)}. Kursy rynkowe mamy tylko dla 1X2 i 2,5 gola; reszta z pary kursow STS."""
    out = {}
    for (market, _), picks in lines.items():
        if market != "Podwójna szansa":
            out.update({(market, k): (p, "STS") for k, p in zip(picks, fair(list(picks.values())))})
    for market, keys, odds in (("Mecz", "1X2", mkt[:3]), ("Liczba goli", ("+2.5", "-2.5"), mkt[3:])):
        if all(odds):
            out.update({(market, k): (p, "rynek") for k, p in zip(keys, fair(odds))})
    for pick in ("1X", "X2", "12"):  # suma dwoch wynikow z rynku Mecz
        out["Podwójna szansa", pick] = (sum(out["Mecz", x][0] for x in pick), out["Mecz", "1"][1])
    return out


def opinions(p, ps, value, src, own, against, ps_yes=PS_YES, zulu=None):
    """Glosy zrodel: (za, przeciw). `own` i `against` to liczby kuponow z Inspiracji na ten typ i na przeciwny."""
    za, przeciw = [], []
    if ps is not None and ps < p - PS_NO:
        przeciw.append("ProSoccer")
    elif ps is not None and ps >= ps_yes:
        za.append("ProSoccer")
    if against > own and against >= INSPIRACJE_YES:
        przeciw.append("Inspiracje")
    elif own >= INSPIRACJE_YES:
        za.append("Inspiracje")
    if zulu is not None and p >= MIN_P and zulu < ZULU_NO:  # poparcie Zulubet nic nie dawalo, wiec sie nie liczy
        przeciw.append("Zulubet")
    if src == "rynek" and value > 1:
        za.append("cena")
    return za, przeciw


def history(db, match, market, pick):
    """Kolejne kursy STS na typ: pierwszy i kazda zmiana, z godzina zbiorki, ktora ja zobaczyla."""
    out = []
    for ts, odds in db.execute("SELECT ts, odds FROM sts_odds WHERE match_id = ? AND market = ? AND pick = ? ORDER BY ts", (match, market, pick)):
        if not out or out[-1]["odds"] != odds:
            out.append(dict(ts=ts, odds=odds))
    return out


def find_legs(db, now, only=()):
    """Wszystkie typy z ostatniej zbiorki z glosami zrodel, od najlepszej ceny. `only`: tylko te mecze."""
    inspiracje = {(m, k, t): n for m, k, t, n in db.execute(
        "SELECT match_id, market, pick, COUNT(DISTINCT number) FROM inspiracje_legs GROUP BY match_id, market, pick")}
    zulu = {(m, k): p / 100 for m, *ps in db.execute("SELECT match_id, p1, px, p2 FROM forecasts WHERE source = 'zulubet'")
            for k, p in zip("1X2", ps)}
    first = {(m, k, t): odds for m, k, t, odds, _ in db.execute("""
        SELECT s.match_id, s.market, s.pick, s.odds, MIN(s.ts) FROM sts_odds s JOIN matches m ON m.id = s.match_id
        WHERE m.kickoff > ? GROUP BY 1, 2, 3 HAVING COUNT(*) > 1""", (iso(now),))}  # jedna zbiorka to jeszcze nie historia
    matches = {}
    for mid, league, kickoff, name, market, line, pick, odds, ts, *x in db.execute(f"""
        SELECT m.id, m.league, m.kickoff, m.home || ' - ' || m.away, s.market, s.line, s.pick, s.odds, MAX(s.ts, COALESCE(c.ts, s.ts)),
               k.h, k.d, k.a, k.over25, k.under25, p.p1, p.px, p.p2, p.over25, p.under25
        FROM sts_odds s JOIN matches m ON m.id = s.match_id
        LEFT JOIN odds k ON k.match_id = s.match_id AND k.source = 'market_avg' AND k.ts = s.ts
        LEFT JOIN prosoccer p ON p.match_id = m.id
        LEFT JOIN sts_checked c ON c.match_id = m.id
        WHERE s.ts = (SELECT MAX(ts) FROM sts_odds) AND m.kickoff > ?
        {f"AND m.id IN ({','.join('?' * len(only))})" if only else ""}""", (iso(now), *only)):
        _, lines, *_ = matches.setdefault(mid, ((mid, league, kickoff, name), {}, x[:5], x[5:], ts))
        lines.setdefault((market, line), {})[pick] = odds
    legs = []
    for head, lines, mkt, ps, ts in matches.values():
        probs = chances(lines, mkt)
        tips = {("Mecz", "1"): ps[0], ("Mecz", "X"): ps[1], ("Mecz", "2"): ps[2],
                ("Liczba goli", "+2.5"): ps[3], ("Liczba goli", "-2.5"): ps[4]}
        if None not in ps[:3]:
            tips.update({("Podwójna szansa", k): sum(tips["Mecz", x] for x in k) for k in ("1X", "X2", "12")})
        for (market, _), picks in lines.items():
            for pick, odds in picks.items():
                p, src = float(probs[market, pick][0]), probs[market, pick][1]
                s = tips.get((market, pick))
                s = None if s is None else s / 100
                if market == "Podwójna szansa":  # przeciwny typ to wygrana pominietej strony
                    rivals = [("Mecz", x) for x in "1X2" if x not in pick]
                else:
                    rivals = [(market, x) for x in picks if x != pick]
                own, against = inspiracje.get((head[0], market, pick), 0), max(inspiracje.get((head[0], *r), 0) for r in rivals)
                z = zulu.get((head[0], pick)) if market == "Mecz" else None
                legs.append(Leg(*head, market, pick, odds, p, s, p * odds, src, own,
                                *opinions(p, s, p * odds, src, own, against,
                                          PS_YES_DC if market == "Podwójna szansa" else PS_YES, z), z, ts, first.get((head[0], market, pick))))
    return sorted(legs, key=lambda x: -x.value)


def ranking(legs, sources=True):
    """Najpewniejsze typy, po jednym na mecz. Ze zrodlami: co najmniej dwa za i zadne przeciw.
    Typ 12 odpada: mowi tylko, ze nie bedzie remisu, wiec trudno go uzasadnic pilkarsko."""
    good = [x for x in legs if x.odds >= MIN_ODDS and x.p >= MIN_P and x.pick != "12"]
    if sources:
        good = [x for x in good if len(x.za) >= MIN_VOTES and not x.przeciw]
    out = {}
    for x in sorted(good, key=lambda x: (-len(x.za) if sources else 0, -x.p)):
        out.setdefault(x.match, x)
    return list(out.values())


def shortage(legs):
    """Dlaczego propozycji jest malo: ile typow przechodzi progi szansy i kursu, ile ma glosy za i ile prognoz ProSoccer."""
    good = [x for x in legs if x.odds >= MIN_ODDS and x.p >= MIN_P and x.pick != "12"]
    return dict(candidates=len(good), one=sum(len(x.za) == 1 and not x.przeciw for x in good), ready=len(ranking(legs)),
                prosoccer=sum(x.ps is not None for x in good), need=MIN_VOTES)


def rejected(legs):
    """Typy, ktore mialyby dosc glosow za, ale ktores zrodlo sie sprzeciwia."""
    return sorted((x for x in legs if x.odds >= MIN_ODDS and x.p >= MIN_P and x.pick != "12"
                   and len(x.za) >= MIN_VOTES and x.przeciw), key=lambda x: -x.p)


def propose(legs, sources=True):
    """{nazwa: typy} z poczatku rankingu. Dluzszy kupon pomijamy, gdy zabraklo typow, zeby byl inny od krotszego."""
    best, out, shorter = ranking(legs, sources), {}, 3
    for name, n in SIZES.items():
        if min(n, len(best)) > shorter:
            out[name] = sorted(best[:n], key=lambda x: x.kickoff)
            shorter = len(out[name])
    return out


def summary(picks, stake):
    """Kurs laczny, szansa, wyplata po podatku i sredni zwrot."""
    odds, p = math.prod(x.odds for x in picks), math.prod(x.p for x in picks)
    win = payout(odds, stake)
    return dict(odds=odds, p=p, win=win, avg=p * win)


def save_coupon(db, now, style, stake, picks, mode="offline"):
    """mode: online = uzytkownik stawia go naprawde w STS, offline = na papierze."""
    s = summary(picks, stake)
    with db:
        return db.execute("INSERT INTO coupons(ts, style, stake, odds, p, legs, mode) VALUES(?,?,?,?,?,?,?)", (
            iso(now), style, stake, s["odds"], s["p"], json.dumps([x._asdict() for x in picks]), mode)).lastrowid


def strategies(legs):
    """{nazwa: typy} wszystkich strategii symulatora."""
    out = propose(legs)
    out.update({f"{k} bez zrodel": v for k, v in propose(legs, sources=False).items()})
    popular = {}
    for x in sorted(legs, key=lambda x: (-x.inspiracje, -x.p)):
        if x.inspiracje >= INSPIRACJE_YES and x.odds >= MIN_ODDS:
            popular.setdefault(x.match, x)
    if len(popular) > 3:
        out["popularne w inspiracjach"] = sorted(list(popular.values())[:SIZES["rozsadny"]], key=lambda x: x.kickoff)
    return out


def simulate(db, now, legs):
    """Zapisuje kupony symulatora: kazda wlaczona strategia gra dziennie tyle, ile w ustawieniach (domyslnie 1),
    a kazdy mecz najwyzej raz w strategii. Kolejny kupon z tego samego dnia bierze nastepne typy z rankingu."""
    opts = load_settings(db)
    if not opts["simulator"]:
        return []
    day, used, today, played = now.astimezone(ZoneInfo("Europe/Warsaw")).date(), {}, {}, {}
    for style, ts, picks in db.execute("SELECT style, ts, legs FROM coupons WHERE mode = 'symulator'"):
        ids = {x["match"] for x in json.loads(picks)}
        used.setdefault(style, set()).update(ids)
        if datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(ZoneInfo("Europe/Warsaw")).date() == day:
            today.setdefault(style, set()).update(ids)
            played[style] = played.get(style, 0) + 1
    soon = [x for x in legs if iso(now) < x.kickoff <= iso(now + SIM_WINDOW)]
    saved = []
    for style in STRATEGIES:
        if style in opts["off"]:
            continue
        mine, old = today.get(style, set()), used.get(style, set())
        for _ in range(opts["coupons"] - played.get(style, 0)):
            picks = strategies([x for x in soon if x.match not in mine]).get(style, [])
            ids = {x.match for x in picks}
            if not picks or ids & old:
                break
            save_coupon(db, now, style, opts["stake"], picks, "symulator")
            saved.append(style)
            mine = mine | ids
    return saved


def simulation(db, mode="symulator", name=None):
    """Bilans i to, czego nalezalo oczekiwac z wyliczonych szans: symulator po strategiach, inne tryby w calosci.
    mode moze byc lista trybow liczonych razem pod nazwa name."""
    modes = [mode] if isinstance(mode, str) else list(mode)
    scores, out = load_scores(db), {}
    for style, ts, stake, odds, p, legs, won, paid in db.execute("""SELECT style, ts, stake, odds, p, legs, won, paid
            FROM coupons WHERE mode IN (%s) ORDER BY ts, id""" % ",".join("?" * len(modes)), modes):
        style = style if mode == "symulator" else name or mode
        s = out.setdefault(style, dict(style=style, coupons=0, settled=0, won=0, won_expected=0, staked=0,
                                       legs=0, legs_hit=0, legs_expected=0, points=[]))
        s["coupons"] += 1
        for x in json.loads(legs):
            if x["match"] in scores:
                s["legs"] += 1
                s["legs_hit"] += hit(x["market"], x["pick"], *map(int, scores[x["match"]].split("-")))
                s["legs_expected"] += x["p"]
        if won is not None:
            s["settled"] += 1
            s["won"] += won
            s["won_expected"] += p
            s["staked"] += stake
            last = s["points"][-1] if s["points"] else dict(balance=0, expected=0)
            s["points"].append(dict(ts=ts, balance=last["balance"] + paid - stake,
                                    expected=last["expected"] + p * payout(odds, stake) - stake))
    return [out[k] for k in STRATEGIES if k in out] if mode == "symulator" else list(out.values())


def load_scores(db):
    """Wyniki po 90 minutach: z ProSoccer, a wpisane recznie maja pierwszenstwo."""
    scores = dict(db.execute("SELECT match_id, score FROM prosoccer WHERE score IS NOT NULL AND match_id IS NOT NULL")
                  .fetchall() + db.execute("SELECT match_id, score FROM results").fetchall())
    return {m: s for m, s in scores.items() if s != VOID}


VOID = "void"  # mecz sie nie odbyl: typ liczy sie po kursie 1,00


def load_void(db):
    return {m for m, in db.execute("SELECT match_id FROM results WHERE score = ?", (VOID,))}


def edit_coupon(db, cid, stake, mode, odds):
    """Poprawka po rozjezdzie z STS: stawka, tryb, kursy typow (odds: {mecz: kurs}); typy spoza odds wypadaja.
    Kupon liczony od nowa; po usunieciu typu strategia to 'wlasny', zeby nie psuc porownania strategii."""
    row = db.execute("SELECT style, legs FROM coupons WHERE id = ? AND mode != 'symulator'", (cid,)).fetchone()
    if not row:
        return False
    legs = [dict(x, odds=odds[x["match"]]) for x in json.loads(row[1]) if x["match"] in odds]
    if not legs:
        raise ValueError("Kupon musi mieć choć jeden typ.")
    void = load_void(db)
    left = [x for x in legs if x["match"] not in void]
    style = row[0] if len(legs) == len(json.loads(row[1])) else "wlasny"
    db.execute("UPDATE coupons SET stake=?, mode=?, style=?, legs=?, odds=?, p=?, won=NULL, paid=NULL WHERE id=?",
               (stake, mode, style, json.dumps(legs), math.prod(x["odds"] for x in left), math.prod(x["p"] for x in left), cid))
    settle(db)
    return True


def set_result(db, match, score):
    """Wynik wpisany recznie, VOID albo None (cofniecie). Kupony z tym meczem liczy od nowa."""
    db.execute("DELETE FROM results WHERE match_id = ?", (match,))
    if score:
        db.execute("INSERT INTO results VALUES(?,?)", (match, score))
    void = load_void(db)
    for cid, legs in db.execute("SELECT id, legs FROM coupons").fetchall():
        legs = json.loads(legs)
        if match in {x["match"] for x in legs}:  # kurs i szansa kuponu to zawsze iloczyn typow, ktore sie licza
            left = [x for x in legs if x["match"] not in void]
            db.execute("UPDATE coupons SET odds=?, p=?, won=NULL, paid=NULL WHERE id=?",
                       (math.prod(x["odds"] for x in left), math.prod(x["p"] for x in left), cid))
    settle(db)


def settle(db):
    """Jeden zly typ przegrywa kupon od razu. Gdy nie odbyl sie zaden mecz, wraca cala stawka."""
    scores, void = load_scores(db), load_void(db)
    for cid, stake, odds, legs in db.execute(
            "SELECT id, stake, odds, legs FROM coupons WHERE won IS NULL").fetchall():
        hits = []
        for x in json.loads(legs):
            if x["match"] in void:
                continue
            if x["match"] in scores:
                h, a = map(int, scores[x["match"]].split("-"))
                hits.append(hit(x["market"], x["pick"], h, a))
            else:
                hits.append(None)
        if False in hits or None not in hits:
            won = False not in hits
            db.execute("UPDATE coupons SET won=?, paid=? WHERE id=?", (won, 0 if not won else payout(odds, stake) if hits else stake, cid))


def line(x):
    when = datetime.fromisoformat(x.kickoff.replace("Z", "+00:00")).astimezone()
    ps = f"{x.ps:4.0%}" if x.ps is not None else "  - "
    return (f"  {when:%d.%m %H:%M}  {x.league:3}  {x.name:36.36}  {x.market + ': ' + x.pick:32}  {x.odds:5.2f}"
            f"  szansa {x.p:4.0%}  ProSoccer {ps}  Inspiracje {x.inspiracje:2}  za: {', '.join(x.za) or '-'}"
            + (f"  PRZECIW: {', '.join(x.przeciw)}" if x.przeciw else ""))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--stawka", type=float, default=2)
    ap.add_argument("--symuluj", action="store_true")
    ap.add_argument("--rozlicz", action="store_true")
    a = ap.parse_args()
    if a.stawka <= 0:
        ap.error("stawka musi byc wieksza od 0")
    db, now = connect(), datetime.now(UTC)
    prepare(db)
    if a.rozlicz:
        with db:
            settle(db)
        for mode, style, n, done, won, staked, paid in db.execute("""
                SELECT mode, style, COUNT(*), COUNT(won), COALESCE(SUM(won), 0), SUM(CASE WHEN won IS NULL THEN 0 ELSE stake END),
                COALESCE(SUM(paid), 0) FROM coupons GROUP BY mode, style"""):
            print(f"{mode:8} {style:20} kuponow {n}, rozliczonych {done}, trafionych {won}, bilans {paid - staked:+.2f} zl")
        return 0
    last = db.execute("SELECT MAX(ts) FROM sts_odds").fetchone()[0]
    age = (now - datetime.fromisoformat(last.replace("Z", "+00:00"))).total_seconds() / 3600 if last else 1e9
    if age > MAX_AGE_H:
        print("Kursy STS sa starsze niz 12 godzin albo ich brak. Uruchom najpierw: python collect.py")
        return 1
    legs = find_legs(db, now)
    print(f"Kursy sprzed {age:.1f} h, meczow {len({x.match for x in legs})}, typow z poparciem co najmniej {MIN_VOTES} zrodel: {len(ranking(legs))}")
    found = propose(legs)
    if not found:
        print("Za malo typow z poparciem zrodel. Pobierz kupony (python inspiracje.py pobierz) albo poczekaj na nowe mecze.")
    for name, picks in found.items():
        s = summary(picks, a.stawka)
        print(f"\n{name.upper()}: {len(picks)} zdarzen, kurs {s['odds']:.1f}, {a.stawka:.2f} zl -> {s['win']:.2f} zl"
              f", szansa 1 na {1 / s['p']:.0f}, srednio wraca {s['avg']:.2f} zl")
        print(*map(line, picks), sep="\n")
    if a.symuluj:
        print(f"\nSymulator, nowe kupony: {', '.join(simulate(db, now, legs)) or 'brak'}")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
