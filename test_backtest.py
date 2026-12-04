import numpy as np
import pandas as pd
import pytest

import backtest as b


def league(seed=0):
    """Sztuczna liga 8 druzyn, kazda z inna sila; mecze co tydzien w soboty."""
    rng, rows = np.random.default_rng(seed), []
    day = pd.Timestamp("2016-08-06")
    for week in range(90):
        order = rng.permutation(8)
        for h, a in order.reshape(4, 2):
            rows.append(dict(date=day, home=f"T{h}", away=f"T{a}", hg=rng.poisson(1.5 * 1.15 ** (h - a)),
                             ag=rng.poisson(1.2 * 1.15 ** (a - h)), hst=np.nan, ast=np.nan,
                             season=2016 if week < 45 else 2017))
        day += pd.Timedelta(days=7)
    df = pd.DataFrame(rows)
    return df.assign(round=df.date - pd.Timedelta(days=1))


def test_predictions_do_not_see_the_future():
    df = league()
    full = b.predict(df, 365, 3.0, 0.0)
    cut = df["round"].unique()[60]
    changed = df.copy()
    changed.loc[changed["round"] >= cut, ["hg", "ag"]] = 9
    again = b.predict(changed, 365, 3.0, 0.0)
    upto = df["round"] <= cut
    cols = ["dcH", "dcD", "dcA", "dcO", "dcU"]
    pd.testing.assert_frame_equal(full.loc[upto, cols], again.loc[upto, cols])
    assert not np.allclose(full.loc[~upto, cols], again.loc[~upto, cols])


def test_model_finds_stronger_team():
    df = b.predict(league(), 365, 1.0, 0.0).dropna(subset=["dcH"])
    gap = df.home.str[1].astype(int) - df.away.str[1].astype(int)
    assert df.dcH[gap >= 4].mean() > 0.6 > 0.35 > df.dcH[gap <= -4].mean()


def test_outcome_probs_and_fair_odds():
    p = b.outcome_probs(1.5, 1.2, -0.05)
    assert sum(p[:3]) == pytest.approx(1) and p[3] + p[4] == pytest.approx(1)
    true = np.array([[0.5, 0.3, 0.2]])
    for o in ([2.0, 3.4, 3.6], [1.2, 4.5], [1.01, 21, 60]):
        assert b.ako.fair(o) == pytest.approx(list(b.fair([o])[0]))
    assert b.fair(1 / true ** 0.95)[0] == pytest.approx(true[0])  # marza nalozona metoda potegowa


def test_coupon_settlement():
    sel = pd.DataFrame([
        dict(round=1, match=1, pick="H", odds=2.0, win=True, mix=.6, mkt=.5, dc=.5, close=.5),
        dict(round=1, match=1, pick="O", odds=2.0, win=False, mix=.55, mkt=.5, dc=.5, close=.5),
        dict(round=1, match=2, pick="H", odds=3.0, win=True, mix=.4, mkt=.4, dc=.4, close=.4),
        dict(round=2, match=3, pick="H", odds=2.0, win=True, mix=.5, mkt=.5, dc=.5, close=.5)])
    [c] = b.coupons(sel, "mix", 2, False).itertuples()  # jeden typ na mecz; kolejka 2 ma za malo meczow
    assert c.ret == pytest.approx(6 * 0.88) and c.ev == pytest.approx(1.44)
    assert len(b.coupons(sel, "mix", 2, True)) == 1 and b.coupons(sel, "mkt", 2, True).index.tolist() == [1]
    assert b.longest_loss([True, False, False, True, False]) == 2


def test_long_coupon():
    legs = list(pd.DataFrame(dict(match=[1, 1, 2, 3], odds=[3.0, 3.0, 4.0, 5.0])).itertuples())
    chosen, odds = b.long_coupon(legs, 10)
    assert [x.match for x in chosen] == [1, 2] and odds == 12
    assert b.long_coupon(legs, 100) is None
    assert b.payout(1000) == pytest.approx(1760) and b.payout(10000) == pytest.approx(15840)
