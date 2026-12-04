"""Etap 1: Dixon-Coles krok po kroku w czasie, porownanie z rynkiem i symulacja AKO.

python backtest.py tune   dobor parametrow modelu (sezony DEV)
python backtest.py        raport na sezonach DEV
python backtest.py ako    kupony z kursem 100, 1000 i 10000 (sezony DEV)
python backtest.py final  test koncowy na sezonie FINAL; uruchamiac raz, po zamknieciu decyzji
"""
import io
import sys
from itertools import product
from multiprocessing import Pool

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar
from scipy.stats import poisson

import ako

from collect import CACHE, FD, fetch

LEAGUES = ["E0", "SP1", "D1", "I1", "F1", "POL"]
SEASONS = range(2014, 2026)             # rok rozpoczecia; wczesne sezony sluza tylko do nauki
PREDICT_FROM = 2017                     # od tad model robi prognozy
DEV, FINAL = range(2019, 2025), 2025    # na sezonach 2017-18 uczy sie pierwsza mieszanka z rynkiem
PARAMS = dict(half_life=365, ridge=2.0, shots=0.3)  # wybrane przez `tune`
TAX, STAKE, MIN_P = 0.88, 2.0, 0.35
X12, OU = ["H", "D", "A"], ["O", "U"]


# --- dane ---

def first_col(df, *names):
    """Pierwsza niepusta wartosc z podanych kolumn; kurs <= 1 to blad danych."""
    out = pd.Series(np.nan, index=df.index)
    for n in names:
        if n in df:
            out = out.fillna(pd.to_numeric(df[n], errors="coerce"))
    return out.where(out > 1)


def parse_history(page, league):
    raw = pd.read_csv(io.StringIO(page), on_bad_lines="warn")
    pol = league == "POL"
    raw = raw.dropna(subset=["Date", "HG" if pol else "FTHG", "AG" if pol else "FTAG"])
    df = pd.DataFrame({
        "league": league, "date": pd.to_datetime(raw["Date"], dayfirst=True, format="mixed"),
        "home": raw["Home" if pol else "HomeTeam"], "away": raw["Away" if pol else "AwayTeam"],
        "hg": raw["HG" if pol else "FTHG"].astype(int), "ag": raw["AG" if pol else "FTAG"].astype(int)})
    df["hst"] = pd.to_numeric(raw["HST"], errors="coerce") if "HST" in raw else np.nan
    df["ast"] = pd.to_numeric(raw["AST"], errors="coerce") if "AST" in raw else np.nan
    for k in X12:
        df["close" + k] = first_col(raw, f"AvgC{k}")
        # Ekstraklasa ma tylko kursy zamkniecia: sluza do oceny trafnosci, nie do symulacji gry
        df["avg" + k] = df["close" + k] if pol else first_col(raw, f"Avg{k}", f"BbAv{k}")
        df["bet" + k] = np.nan if pol else first_col(raw, f"B365{k}")
    for k, s in zip(OU, (">2.5", "<2.5")):
        df["close" + k] = first_col(raw, "AvgC" + s)
        df["avg" + k] = first_col(raw, "Avg" + s, "BbAv" + s)
        df["bet" + k] = first_col(raw, "B365" + s)
    if pol:
        df["season"] = raw["Season"].astype(str).str[:4].astype(int)
    return df


def load_history(league):
    folder = CACHE / "history"
    folder.mkdir(parents=True, exist_ok=True)
    parts = []
    for year in ([None] if league == "POL" else SEASONS):
        path = "new/POL.csv" if year is None else f"mmz4281/{year % 100:02}{(year + 1) % 100:02}/{league}.csv"
        cache = folder / path.replace("/", "_")
        if not cache.exists():
            cache.write_text(fetch(FD + path), encoding="utf-8", newline="")
        part = parse_history(cache.read_text(encoding="utf-8"), league)
        parts.append(part if year is None else part.assign(season=year))
    df = pd.concat(parts)
    df = df[df.season.isin(SEASONS)].sort_values("date", kind="stable").reset_index(drop=True)
    # Kolejka zaczyna sie w piatek albo wtorek: wtedy football-data spisuje kursy na kolejne dni.
    df["round"] = df.date - pd.to_timedelta(df.date.dt.weekday.map({4: 0, 5: 1, 6: 2, 0: 3, 1: 0, 2: 1, 3: 2}), "D")
    return df


# --- model ---

def fit_goals(h, a, y_h, y_a, w, n, ridge, start):
    """Sila ataku i obrony druzyn z wazonego Poissona; ridge sciaga do sredniej ligi."""
    def loss(t):
        mu, adv, att, dfn = t[0], t[1], t[2:2 + n], t[2 + n:]
        lh, la = np.exp(mu + adv + att[h] - dfn[a]), np.exp(mu + att[a] - dfn[h])
        rh, ra = w * (lh - y_h), w * (la - y_a)
        value = (w * (lh - y_h * np.log(lh) + la - y_a * np.log(la))).sum() + ridge * (att @ att + dfn @ dfn)
        grad = np.concatenate([
            [(rh + ra).sum(), rh.sum()],
            np.bincount(h, rh, n) + np.bincount(a, ra, n) + 2 * ridge * att,
            -np.bincount(a, rh, n) - np.bincount(h, ra, n) + 2 * ridge * dfn])
        return value, grad
    return minimize(loss, start, jac=True, method="L-BFGS-B").x


def dc_factor(x, y, lh, la, rho):
    """Poprawka Dixona-Colesa dla wynikow 0-0, 0-1, 1-0, 1-1."""
    return np.select([(x == 0) & (y == 0), (x == 0) & (y == 1), (x == 1) & (y == 0), (x == 1) & (y == 1)],
                     [1 - lh * la * rho, 1 + lh * rho, 1 + la * rho, 1 - rho], 1.0)


def fit_rho(x, y, lh, la, w):
    return minimize_scalar(lambda r: -(w * np.log(np.maximum(dc_factor(x, y, lh, la, r), 1e-9))).sum(),
                           bounds=(-0.2, 0.1), method="bounded").x


def outcome_probs(lh, la, rho, size=13):
    """P(1), P(X), P(2), P(powyzej 2,5), P(ponizej 2,5)."""
    x, y = np.indices((size, size))
    m = np.outer(poisson.pmf(range(size), lh), poisson.pmf(range(size), la)) * dc_factor(x, y, lh, la, rho)
    m /= m.sum()
    over = m[x + y > 2].sum()
    return m[x > y].sum(), m[x == y].sum(), m[x < y].sum(), over, 1 - over


def predict(df, half_life, ridge, shots):
    """Prognozy dla jednej ligi; kazda kolejka widzi tylko mecze sprzed jej pierwszego dnia."""
    teams = {t: i for i, t in enumerate(sorted(set(df.home) | set(df.away)))}
    n, h, a = len(teams), df.home.map(teams).to_numpy(), df.away.map(teams).to_numpy()
    hg, ag = df.hg.to_numpy(), df.ag.to_numpy()
    hst, ast = df.hst.to_numpy(float), df.ast.to_numpy(float)
    start, out = np.zeros(2 + 2 * n), np.full((len(df), 5), np.nan)
    for day, idx in df[df.season >= PREDICT_FROM].groupby("round").groups.items():
        past = ((df.date < day) & (df.date >= day - pd.Timedelta(days=4 * half_life))).to_numpy()
        w = 0.5 ** ((day - df.date[past]).dt.days.to_numpy() / half_life)
        ph, pa, gh, ga, sh, sa = h[past], a[past], hg[past], ag[past], hst[past], ast[past]
        known = ~np.isnan(sh + sa)
        y_h, y_a = gh.astype(float), ga.astype(float)
        if shots and known.any():
            # strzaly celne mniej zaleza od szczescia niz gole; przeliczone srednia skutecznoscia
            rate = (gh + ga)[known].sum() / (sh + sa)[known].sum()
            y_h = np.where(known, (1 - shots) * gh + shots * rate * sh, gh)
            y_a = np.where(known, (1 - shots) * ga + shots * rate * sa, ga)
        t = start = fit_goals(ph, pa, y_h, y_a, w, n, ridge, start)
        lam_h = lambda i, j: np.exp(t[0] + t[1] + t[2 + i] - t[2 + n + j])
        lam_a = lambda i, j: np.exp(t[0] + t[2 + j] - t[2 + n + i])
        rho = fit_rho(gh, ga, lam_h(ph, pa), lam_a(ph, pa), w)
        for i in idx:
            out[i] = outcome_probs(lam_h(h[i], a[i]), lam_a(h[i], a[i]), rho)
    return df.assign(**{"dc" + k: out[:, i] for i, k in enumerate(X12 + OU)})


def fair(odds):
    """Szanse bez marzy metoda potegowa: suma (1/kurs)^k = 1."""
    q = 1 / np.asarray(odds, float)
    lo, hi = np.full(len(q), 0.5), np.full(len(q), 3.0)
    for _ in range(50):
        k = (lo + hi) / 2
        big = (q ** k[:, None]).sum(1) > 1
        lo, hi = np.where(big, k, lo), np.where(big, hi, k)
    p = q ** ((lo + hi) / 2)[:, None]
    return p / p.sum(1, keepdims=True)


def mix(weights, p_dc, p_mkt):
    z = weights[0] * np.log(p_dc) + weights[1] * np.log(p_mkt)
    e = np.exp(z - z.max(1, keepdims=True))
    return e / e.sum(1, keepdims=True)


def logloss(p, y):
    return -np.log(p[np.arange(len(y)), y])


def cols(df, prefix, keys):
    return df[[prefix + k for k in keys]].to_numpy(float)


def results(df, keys):
    if keys is X12:
        return np.select([df.hg > df.ag, df.hg == df.ag], [0, 1], 2)
    return np.where(df.hg + df.ag > 2, 0, 1)


def add_blend(df, upto):
    """Mieszanka model + rynek; wagi dla sezonu pochodza wylacznie z wczesniejszych sezonow."""
    df = df[(df.season >= PREDICT_FROM) & (df.season <= upto)].reset_index(drop=True)
    for keys in (X12, OU):
        df[["mkt" + k for k in keys]] = fair(cols(df, "avg", keys))
        df[["cl" + k for k in keys]] = fair(cols(df, "close", keys))
        df[["mix" + k for k in keys]] = np.nan
        p_dc, p_mkt, y = cols(df, "dc", keys), cols(df, "mkt", keys), results(df, keys)
        ok = ~np.isnan(p_dc + p_mkt).any(1)
        for season in range(DEV[0], upto + 1):
            tr, te = ok & (df.season < season), ok & (df.season == season)
            weights = minimize(lambda v: logloss(mix(v, p_dc[tr], p_mkt[tr]), y[tr]).mean(), [0.1, 0.9]).x
            df.loc[te, ["mix" + k for k in keys]] = mix(weights, p_dc[te], p_mkt[te])
            df.loc[te, "w" + keys[0]] = weights[0]
    return df


# --- raport ---

def boot(values, reps=4000):
    """95-procentowy przedzial sredniej."""
    v = np.asarray(values, float)
    means = np.random.default_rng(0).choice(v, (reps, len(v))).mean(1)
    return np.percentile(means, [2.5, 97.5])


def accuracy(df):
    print("\nTRAFNOSC (log-loss i Brier: mniej = lepiej; roznica ujemna = mieszanka lepsza od rynku)")
    for name, keys in (("1X2", X12), ("gole 2,5", OU)):
        for league in ["razem", *LEAGUES]:
            d = df if league == "razem" else df[df.league == league]
            p = {s: cols(d, s, keys) for s in ("dc", "mkt", "mix")}
            ok = ~np.isnan(sum(p.values())).any(1)
            if not ok.any():
                continue
            y = results(d, keys)[ok]
            ll = {s: logloss(v[ok], y) for s, v in p.items()}
            br = {s: ((v[ok] - np.eye(len(keys))[y]) ** 2).sum(1).mean() for s, v in p.items()}
            diff = ll["mix"] - ll["mkt"]
            lo, hi = boot(diff)
            print(f"{name:8} {league:5} n={len(y):5}  log-loss model {ll['dc'].mean():.4f}  rynek {ll['mkt'].mean():.4f}"
                  f"  mieszanka {ll['mix'].mean():.4f}  roznica {diff.mean():+.5f} [{lo:+.5f}; {hi:+.5f}]"
                  f"  Brier {br['dc']:.4f}/{br['mkt']:.4f}/{br['mix']:.4f}")
        print("  waga modelu w mieszance wg sezonu:", df.groupby("season")["w" + keys[0]].first().round(3).to_dict())
    print("\nKALIBRACJA 1X2: srednia prognoza -> rzeczywista czestosc (n)")
    hit = np.eye(3)[results(df, X12)].ravel()
    for s, label in (("dc", "model"), ("mkt", "rynek"), ("mix", "mieszanka")):
        p = cols(df, s, X12).ravel()
        bins = [(p >= lo) & (p < lo + 0.15) for lo in np.arange(0, 0.9, 0.15)]
        print(f"  {label:9}", "  ".join(f"{p[b].mean():.3f}->{hit[b].mean():.3f} ({b.sum()})" for b in bins if b.any()))


def selections(df):
    """Wszystkie typy do zagrania: cena jednego bukmachera (Bet365) zastepuje tu STS."""
    parts = []
    for keys in (X12, OU):
        y = results(df, keys)
        for i, k in enumerate(keys):
            parts.append(pd.DataFrame({
                "round": df["round"], "match": df.index, "pick": k, "odds": df["bet" + k], "win": y == i,
                "mix": df["mix" + k], "mkt": df["mkt" + k], "dc": df["dc" + k], "close": df["cl" + k]}))
    return pd.concat(parts).dropna().reset_index(drop=True)


def coupons(sel, strategy, n, threshold):
    """Jeden kupon z n roznych meczow na kolejke. Zwraca wiersz na kupon."""
    s = sel[sel["mkt"] >= MIN_P]
    if strategy == "losowo":
        s = s.assign(score=np.random.default_rng(1).random(len(s)), p=s.mkt)
    elif strategy == "faworyci":
        s = s.assign(score=s.mkt, p=s.mkt)
    else:
        s = s.assign(score=s[strategy] * s.odds, p=s[strategy])
    s = s.sort_values("score", ascending=False).drop_duplicates(["round", "match"])
    s = s.groupby("round").head(n)
    g = s.assign(po=s.p * s.odds, co=s.close * s.odds).groupby("round").agg(
        size=("win", "size"), win=("win", "all"), odds=("odds", "prod"), ev=("po", "prod"), clv=("co", "prod"))
    g = g[g["size"] == n]
    if threshold:
        g = g[g.ev * TAX > 1]
    return g.assign(ret=g.win * g.odds * TAX, clv=g.clv * TAX)


def longest_loss(wins):
    best = run = 0
    for w in wins:
        run = 0 if w else run + 1
        best = max(best, run)
    return best


def betting(df):
    sel = selections(df)
    print("\nPOJEDYNCZE TYPY, zwrot z 1 zl przed podatkiem (do zysku po podatku na singlach trzeba > 1,136)")
    for s, label in (("mix", "mieszanka"), ("mkt", "sam rynek"), ("dc", "sam model")):
        for edge in (1.0, 1.03, 1.06):
            b = sel[(sel[s] * sel.odds > edge) & (sel.mkt >= MIN_P)]
            if len(b) < 30:
                print(f"  {label:9} przewaga > {edge - 1:.0%}: n={len(b)}, za malo")
                continue
            r = b.win * b.odds
            lo, hi = boot(r)
            print(f"  {label:9} przewaga > {edge - 1:.0%}: n={len(b):5}  obiecane {(b[s] * b.odds).mean():.3f}"
                  f"  wynik {r.mean():.3f} [{lo:.3f}; {hi:.3f}]  wg kursow zamkniecia {(b.close * b.odds).mean():.3f}")
    print(f"\nAKO po {STAKE:.0f} zl, jeden kupon na kolejke, po podatku 12% (zwrot 1,00 = na zero)")
    for n in (3, 5):
        for s, label, thr in (("mix", "mieszanka", False), ("mix", "mieszanka, tylko nad progiem", True),
                              ("mkt", "sam rynek", False), ("mkt", "sam rynek, tylko nad progiem", True),
                              ("dc", "sam model", False), ("faworyci", "faworyci", False), ("losowo", "losowo", False)):
            c = coupons(sel, s, n, thr)
            if c.empty:
                print(f"  {n} zd. {label:29} brak kuponow")
                continue
            lo, hi = boot(c.ret)
            print(f"  {n} zd. {label:29} kuponow {len(c):4}  trafione {c.win.sum():3}  sr. kurs {c.odds.mean():6.1f}"
                  f"  zwrot {c.ret.mean():.2f} [{lo:.2f}; {hi:.2f}]  bilans {STAKE * (c.ret - 1).sum():+7.0f} zl"
                  f"  wg zamkniecia {c.clv.mean():.2f}  seria strat {longest_loss(c.win)}")


STYLES = {"drobne 1,3-1,7": (1.3, 1.7), "srednie 1,7-2,5": (1.7, 2.5), "wysokie 2,5-4,0": (2.5, 4.0)}


def payout(odds, stake=STAKE):
    return ako.payout(odds, stake)


def long_coupon(legs, target):
    """Dobiera typy w podanej kolejnosci, po jednym na mecz, az kurs laczny osiagnie cel; inaczej None."""
    chosen, odds, used = [], 1.0, set()
    for leg in legs:
        if leg.match not in used:
            used.add(leg.match)
            chosen.append(leg)
            odds *= leg.odds
            if odds >= target:
                return chosen, odds
    return None


def long_shots(df):
    sel = selections(df)
    sel["value"] = sel.mkt * sel.odds
    print(f"\nWYSOKIE AKO po {STAKE:.0f} zl, jeden kupon na kolejke; szansa i zwrot liczone z kursow zamkniecia")
    for (style, (lo, hi)), target, pick in product(STYLES.items(), (100, 1000, 10000), ("cena", "losowo")):
        s = sel[(sel.odds >= lo) & (sel.odds <= hi)]
        s = s.sort_values("value", ascending=False) if pick == "cena" else s.sample(frac=1, random_state=1)
        rows = []
        for _, g in s.groupby("round", sort=True):
            c = long_coupon(g.itertuples(), target)
            if c:
                legs, odds = c
                p = np.prod([x.close for x in legs])
                rows.append((len(legs), odds, p, p * payout(odds), sum(not x.win for x in legs)))
        if not rows:
            print(f"  {style}  cel {target:5}  {pick:6}  za malo meczow")
            continue
        n, odds, p, ev, missed = map(np.array, zip(*rows))
        print(f"  {style}  cel {target:5}  {pick:6}  kuponow {len(n):3}  zdarzen {n.mean():4.1f}  kurs {np.median(odds):6.0f}"
              f"  szansa 1 na {1 / p.mean():6.0f}  z {STAKE:.0f} zl wraca {ev.mean():.2f} zl"
              f"  oczekiwane trafienia {p.sum():.2f}, faktyczne {(missed == 0).sum()}, o jeden typ {(missed == 1).sum()}")


def run(pool, data, params):
    return pd.concat(pool.starmap(predict, [(d, *params.values()) for d in data]), ignore_index=True)


def main(mode):
    if mode not in ("dev", "tune", "ako", "final"):
        sys.exit(__doc__)
    last = FINAL if mode == "final" else DEV[-1]
    data = [d[d.season <= last] for d in map(load_history, LEAGUES)]
    with Pool(len(data)) as pool:
        if mode == "tune":
            for hl, ridge, shots in product((365, 540), (1.0, 2.0, 3.0), (0.2, 0.3, 0.4)):
                df = run(pool, data, dict(half_life=hl, ridge=ridge, shots=shots))
                df = df[df.season.isin(DEV)]
                print(hl, ridge, shots, *(f"{logloss(cols(df, 'dc', k), results(df, k)).mean():.5f}" for k in (X12, OU)),
                      flush=True)
            return
        df = add_blend(run(pool, data, PARAMS), last)
    df = df[df.season == FINAL if mode == "final" else df.season.isin(DEV)].reset_index(drop=True)
    print(f"Sezony {df.season.min()}-{df.season.max() + 1}, meczow {len(df)}, parametry {PARAMS}")
    if mode == "ako":
        return long_shots(df)
    accuracy(df)
    betting(df)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1] if sys.argv[1:] else "dev")
