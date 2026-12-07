import sqlite3

import ako
import collect as c
import stats


def leg(match, pick="1", **kw):
    return ako.Leg(**dict(dict(match=match, league="E0", kickoff="2026-12-05T15:00:00Z", name="A - B", market="Mecz", pick=pick, odds=2.0, p=.5,
                               ps=None, value=1, src="STS", inspiracje=0, za=["Inspiracje"], przeciw=[]), **kw))


def test_statistics():
    db = sqlite3.connect(":memory:")
    db.executescript(c.SCHEMA)
    ako.prepare(db)
    now = c.datetime(2026, 12, 5, 9, tzinfo=c.UTC)
    for i in "abc":
        db.execute("INSERT INTO matches VALUES(?,'E0','2026-12-05T15:00:00Z','A','B')", (i,))
        for ts, odds in (("2026-12-05T09:00:00Z", (1.5, 4, 6)), ("2026-12-05T16:00:00Z", (9, 4, 1.1))):  # drugie juz po rozpoczeciu
            db.executemany("INSERT INTO sts_odds VALUES(?,?,'Mecz','',?,?)", [(ts, i, k, o) for k, o in zip("1X2", odds)])
        db.execute("INSERT INTO forecasts(source, match_id, ts, p1, px, p2) VALUES('zulubet',?,'',?,20,?)", (i, *((60, 20) if i != "b" else (20, 60))))
    db.executemany("INSERT INTO results VALUES(?,?)", [("a", "2-0"), ("b", "0-1")])
    ako.save_coupon(db, now, "wlasny", 3, [leg("a")], "online")
    ako.save_coupon(db, now, "rozsadny", 2, [leg("a"), leg("b")], "offline")
    ako.save_coupon(db, now, "rozsadny", 2, [leg("a"), leg("c")], "symulator")
    ako.settle(db)
    s = stats.everything(db)
    on, off, sim = s["coupons"]
    assert (on["mode"], on["kind"], on["won"], on["staked"], round(on["paid"], 2)) == ("online", "recznie", 1, 3, 5.28)
    assert (off["kind"], off["settled"], off["won"], off["near"]) == ("propozycja", 1, 0, 1)
    assert (sim["kind"], sim["open"], sim["settled"]) == ("automat", 1, 0)
    assert {k: s["picks"]["all"][k] for k in ("count", "done", "hit", "expected")} == dict(count=3, done=2, hit=1, expected=1)
    zulu = next(x for x in s["sources"] if x["name"] == "Zulubet")
    assert zulu == dict(name="Zulubet", count=3, same=2, done=2, hit=2, sts=1)
