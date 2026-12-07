import json
import sqlite3
from datetime import datetime, timezone

import pytest

import ako
import collect as c

NOW = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)


@pytest.fixture
def db():
    db = sqlite3.connect(":memory:")
    db.executescript(c.SCHEMA)
    ako.prepare(db)
    for i, day in enumerate(("03", "05", "05", "06"), 1):  # f1 juz sie odbyl
        db.execute("INSERT INTO matches VALUES(?,?,?,?,?)", (f"f{i}", "E0", f"2026-12-{day}T15:00:00Z", f"H{i}", f"A{i}"))
        for market, line, picks in (("Mecz", "", {"1": 2.0, "X": 3.4, "2": 3.6}),
                                    ("Podwójna szansa", "", {"1X": 1.25, "X2": 1.7, "12": 1.25}),
                                    ("Liczba goli", "1.5", {"+1.5": 1.3, "-1.5": 3.3})):
            db.executemany("INSERT INTO sts_odds VALUES('t',?,?,?,?,?)",
                           [(f"f{i}", market, line, k, v) for k, v in picks.items()])
    db.execute("INSERT INTO odds VALUES('t','f3','market_avg',1.8,3.6,4.4,NULL,NULL)")
    return db


def test_best_price_first_and_no_started_matches(db):
    legs = ako.find_legs(db, NOW)
    assert {x.match for x in legs} == {"f2", "f3", "f4"}
    assert (legs[0].match, legs[0].pick, legs[0].src) == ("f3", "1", "rynek") and legs[0].value > 1
    assert all(x.value < 1 for x in legs if x.match != "f3")


def test_double_chance_comes_from_match_odds(db):
    p = {(x.market, x.pick): x.p for x in ako.find_legs(db, NOW) if x.match == "f2"}
    assert p["Podwójna szansa", "1X"] == pytest.approx(p["Mecz", "1"] + p["Mecz", "X"])
    assert p["Liczba goli", "+1.5"] + p["Liczba goli", "-1.5"] == pytest.approx(1)


@pytest.mark.parametrize("market, pick, wins", [
    ("Mecz", "1", "20 21"), ("Mecz", "X", "00 11"), ("Podwójna szansa", "X2", "00 11 02"),
    ("Podwójna szansa", "12", "20 21 02"), ("Liczba goli", "+1.5", "20 21 11 02"), ("Liczba goli", "-2.5", "00 20 11 02"),
    ("Obie drużyny - strzelą gola", "tak", "21 11"), ("Obie drużyny - strzelą gola", "nie", "00 20 02"),
    ("1. drużyna - strzeli gola", "tak", "20 21 11"), ("2. drużyna - strzeli gola", "nie", "00 20"),
    ("1. drużyna - liczba goli", "+1.5", "20 21"), ("2. drużyna - liczba goli", "-0.5", "00 20")])
def test_hit(market, pick, wins):
    assert [s for s in ("00", "20", "21", "11", "02") if ako.hit(market, pick, *map(int, s))] == wins.split()


def test_every_collected_market_can_be_settled():
    for market, allowed in c.MARKETS.items():
        for pick in ("+2.5", "-2.5") if allowed == c.TOTAL else allowed.split("|"):
            ako.hit(market, pick, 1, 0)


def test_opinions():
    assert ako.opinions(.7, .75, .97, "STS", 3, 0) == (["ProSoccer", "Inspiracje"], [])
    assert ako.opinions(.8, .64, .97, "STS", 0, 0) == ([], ["ProSoccer"])  # 60%+, ale 16 pkt mniej niz kursy
    assert ako.opinions(.7, None, 1.02, "rynek", 1, 4) == (["cena"], ["Inspiracje"])
    assert ako.opinions(.74, .70, .97, "STS", 0, 0, ako.PS_YES_DC) == ([], [])
    assert ako.opinions(.7, None, 1.02, "STS", 1, 1) == ([], [])


def test_zulubet_can_only_object():
    assert ako.opinions(.65, None, .97, "STS", 0, 0, zulu=.49) == ([], ["Zulubet"])
    assert ako.opinions(.65, None, .97, "STS", 0, 0, zulu=.80) == ([], [])
    assert ako.opinions(.40, None, .97, "STS", 0, 0, zulu=.20) == ([], [])  # sprawdzone tylko dla typow od 60%
    legs = [leg("a", .7, przeciw=["Zulubet"]), leg("b", .7), leg("c", .7, ("Inspiracje",), ["Zulubet"])]
    assert [x.match for x in ako.rejected(legs)] == ["a"]


def test_zulubet_forecast_reaches_only_match_result(db):
    db.execute("UPDATE sts_odds SET odds = CASE pick WHEN '1' THEN 1.4 WHEN 'X' THEN 4.8 ELSE 8 END WHERE match_id='f2' AND market='Mecz'")
    db.execute("INSERT INTO forecasts(source, match_id, p1, px, p2) VALUES('zulubet','f2',45,30,25), ('statarea','f4',1,1,98)")
    x = {(x.match, x.market, x.pick): x for x in ako.find_legs(db, NOW)}
    assert (x["f2", "Mecz", "1"].zulu, x["f2", "Mecz", "1"].przeciw) == (.45, ["Zulubet"])
    assert x["f2", "Podwójna szansa", "1X"].przeciw == [] and x["f4", "Mecz", "1"].zulu is None


def leg(match, p, za=("ProSoccer", "Inspiracje"), przeciw=(), odds=1.4):
    return ako.Leg(match, "E0", "2026-12-05T15:00:00Z", "H - A", "Mecz", "1", odds, p, None, p * odds, "STS", 0, list(za), list(przeciw))


def test_ranking_wants_support_and_one_pick_per_match():
    legs = [leg("a", .75), leg("a", .70, ("ProSoccer", "Inspiracje", "cena")), leg("b", .72), leg("c", .9, ("ProSoccer",)), leg("d", .8, przeciw=["Inspiracje"]),
            leg("e", .59), leg("f", .8, odds=1.29)]
    assert [(x.match, x.p) for x in ako.ranking(legs)] == [("a", .70), ("b", .72)]
    assert [x.match for x in ako.ranking(legs, sources=False)] == ["c", "d", "a", "b"]


def test_coupon_lengths_come_from_available_picks():
    def sizes(n):
        return {k: len(v) for k, v in ako.propose([leg(str(i), .7) for i in range(n)]).items()}
    assert sizes(3) == {} and sizes(5) == {"rozsadny": 5}
    assert sizes(20) == {"rozsadny": 8, "odwazny": 12, "tasiemiec": 20}


def test_inspiracje_votes_reach_the_leg(db):
    for number in "123":
        db.execute("INSERT INTO inspiracje_legs VALUES(?,0,'f2','','','','','Mecz','2',3.6)", (number,))
    x = {(x.market, x.pick): x for x in ako.find_legs(db, NOW) if x.match == "f2"}
    assert x["Mecz", "2"].za == ["Inspiracje"] and x["Mecz", "1"].przeciw == x["Podwójna szansa", "1X"].przeciw == ["Inspiracje"]
    assert x["Podwójna szansa", "X2"].przeciw == []


def test_old_database_gets_mode_column():
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE coupons(id INTEGER PRIMARY KEY, stake REAL)")
    db.execute("INSERT INTO coupons(stake) VALUES(2)")
    ako.prepare(db)
    ako.prepare(db)
    assert db.execute("SELECT mode FROM coupons").fetchall() == [("offline",)]


def test_settlement(db):
    for picks in ("11", "12", "1X"):
        legs = json.dumps([dict(match=f"f{i}", market="Mecz", pick=x) for i, x in enumerate(picks, 2)])
        db.execute("INSERT INTO coupons(stake, odds, legs) VALUES(2, 100, ?)", (legs,))
    add = "INSERT INTO prosoccer(day, league, home, away, match_id, score) VALUES('d','l',?,'a',?,?)"
    db.execute(add, ("x", "f2", "2-1"))
    ako.settle(db)
    assert db.execute("SELECT won FROM coupons").fetchall() == [(None,)] * 3
    db.execute(add, ("y", "f3", "1-1"))
    ako.settle(db)
    assert db.execute("SELECT won, paid FROM coupons").fetchall() == [(0, 0), (0, 0), (1, pytest.approx(176))]


def test_simulator_plays_each_strategy_once_a_day_on_near_matches(db):
    legs = [leg(str(i), .7) for i in range(5)] + [leg("later", .9)._replace(kickoff="2026-12-06T15:00:00Z")]
    legs = [x._replace(inspiracje=3) for x in legs]
    now = datetime(2026, 12, 5, 9, tzinfo=timezone.utc)
    assert ako.simulate(db, now, legs) == ["rozsadny", "rozsadny bez zrodel", "popularne w inspiracjach"]
    assert ako.simulate(db, now, legs) == []
    assert ako.simulate(db, datetime(2026, 12, 4, 23, 30, tzinfo=timezone.utc), legs) == []  # w Polsce to juz 5 grudnia
    assert all("later" not in x for x, in db.execute("SELECT legs FROM coupons"))
    db.executemany("INSERT INTO results VALUES(?,?)", [(str(i), "2-0" if i else "0-1") for i in range(5)])
    ako.settle(db)
    s = ako.simulation(db)[0]
    assert (s["coupons"], s["settled"], s["won"], s["legs"], s["legs_hit"]) == (1, 1, 0, 5, 4)
    assert s["legs_expected"] == pytest.approx(3.5) and s["won_expected"] == pytest.approx(.7 ** 5)
    assert s["points"][0]["balance"] == -2
    assert s["points"][0]["expected"] == pytest.approx(.7 ** 5 * ako.payout(1.4 ** 5, 2) - 2)


def test_simulator_follows_settings(db):
    legs = [leg(str(i), .9 - i / 100) for i in range(20)]
    now = datetime(2026, 12, 5, 9, tzinfo=timezone.utc)
    c.save_settings(db, c.SETTINGS | dict(simulator=False))
    assert ako.simulate(db, now, legs) == []
    c.save_settings(db, c.SETTINGS | dict(coupons=2, stake=5, off=["odwazny", "tasiemiec", "odwazny bez zrodel", "tasiemiec bez zrodel"]))
    assert ako.simulate(db, now, legs) == ["rozsadny"] * 2 + ["rozsadny bez zrodel"] * 2
    assert ako.simulate(db, now, legs) == []
    one, two = [{x["match"] for x in json.loads(k)} for k, in db.execute("SELECT legs FROM coupons WHERE style = 'rozsadny' ORDER BY id")]
    assert len(one) == len(two) == 8 and not one & two
    assert {s for s, in db.execute("SELECT stake FROM coupons")} == {5}


def test_simulation_joins_modes(db):
    for mode in ("online", "offline"):
        db.execute("INSERT INTO coupons (ts, style, stake, odds, p, legs, mode, won, paid) VALUES ('2026-01-01', 'x', 2, 3, .3, '[]', ?, 0, 0)", (mode,))
    assert [s["coupons"] for s in ako.simulation(db, ("online", "offline"), "razem")] == [2]
    assert ako.simulation(db, "online")[0]["style"] == "online"
