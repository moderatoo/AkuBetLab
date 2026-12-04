"""Ile wart jest ProSoccer: prognozy z wynikami z kopii Wayback kontra kursy z tej samej tabeli.

python prosoccer_history.py   (pierwsze uruchomienie pobiera ok. 480 stron, kilkanascie minut)
"""
import re
import sys
import time
from datetime import datetime

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from backtest import boot, fair, logloss, mix
from collect import CACHE, fetch, parse_prosoccer

CDX = ("http://web.archive.org/cdx/search/cdx?url=prosoccer.gr/en/football/predictions/*&output=txt"
       "&fl=original,timestamp&filter=statuscode:200&collapse=digest")


def load():
    folder = CACHE / "wayback"
    folder.mkdir(parents=True, exist_ok=True)
    index = folder / "index.txt"
    if not index.exists():
        index.write_text(fetch(CDX), encoding="utf-8")
    rows, failed = [], 0
    for url, ts in (x.split() for x in index.read_text(encoding="utf-8").splitlines()):
        if not re.fullmatch(r"\d{14}", ts):
            continue
        cache = folder / f"{ts}_{re.sub(r'[^A-Za-z0-9]', '_', url)[-60:]}.html"
        if not cache.exists():
            try:
                cache.write_text(fetch(f"http://web.archive.org/web/{ts}id_/{url}"), encoding="utf-8")
            except (OSError, ValueError):
                failed += 1
                continue
            time.sleep(1)
        # dzien strony nie jest pewny, wiec data kopii sluzy tylko do podzialu na okresy
        day = datetime.strptime(ts[:8], "%Y%m%d").date()
        rows += parse_prosoccer(cache.read_text(encoding="utf-8"), day)
    print(f"nie pobrano: {failed}")
    df = pd.DataFrame(rows).dropna(subset=["score", "p1", "px", "p2", "o1", "ox", "o2"])
    df = df[(df[["o1", "ox", "o2"]] > 1).all(axis=1) & (df[["p1", "px", "p2"]].sum(axis=1).between(95, 105))]
    return df.drop_duplicates(["home", "away", "score", "p1", "o1"]).sort_values("day").reset_index(drop=True)


def main():
    df = load()
    goals = df.score.str.split("-", expand=True).astype(int)
    y = np.select([goals[0] > goals[1], goals[0] == goals[1]], [0, 1], 2)
    p = np.clip(df[["p1", "px", "p2"]].to_numpy(float) / 100, 0.01, 1)
    p, m, hit = p / p.sum(1, keepdims=True), fair(df[["o1", "ox", "o2"]]), np.eye(3)[y]
    print(f"meczow {len(df)}, {df.day.min()} - {df.day.max()}; log-loss ProSoccer {logloss(p, y).mean():.4f}, kursy {logloss(m, y).mean():.4f}")
    for lo, hi in ((0, .2), (.2, .4), (.4, .6), (.6, .72), (.72, 1.01)):
        b = (p >= lo) & (p < hi)
        if b.any():
            print(f"  ProSoccer {p[b].mean():.2f}  kursy {m[b].mean():.2f}  naprawde {hit[b].mean():.2f}  (n={b.sum()})")
    cut = len(df) * 6 // 10  # wagi ze starszych meczow, ocena na nowszych
    w = minimize(lambda v: logloss(mix(v, p[:cut], m[:cut]), y[:cut]).mean(), [0.1, 0.9]).x
    diff = logloss(mix(w, p[cut:], m[cut:]), y[cut:]) - logloss(m[cut:], y[cut:])
    print(f"waga ProSoccer {w[0]:+.3f}, kursow {w[1]:+.3f}; na nowszych {len(diff)} meczach mieszanka minus kursy:"
          f" {diff.mean():+.5f} {boot(diff).round(5)} (ujemne = ProSoccer pomaga)")
    odds = df[["o1", "ox", "o2"]].to_numpy()
    for name, b in (("ProSoccer 72%+", p >= .72), ("ProSoccer widzi 15 pkt wiecej niz kursy", p - m >= .15), ("wszystkie typy", p > 0)):
        b = b & (odds >= 1.3) & (odds <= 4)
        r = (hit * odds)[b]
        print(f"  {name}, kurs 1,3-4: n={len(r)}, zwrot z 1 zl {r.mean():.3f} {boot(r).round(3)}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
