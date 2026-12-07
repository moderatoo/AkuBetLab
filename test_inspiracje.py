import sqlite3
from datetime import datetime, timezone

import collect as c
import inspiracje as s


def slip(odds, *legs):
    return {"m5": {"time": "2026-12-03T10:00:00Z", "odds": odds, "stake": 1.76, "stake_tax": 0.24, "potential_win": 300,
                   "sbk": {"odds": list(legs)}}}


def leg(fid, market, pick, day="05", **kw):
    return dict(fid=fid, startsAt=f"2026-12-{day}T15:00:00Z", homeName="A ", awayName="B", marketName=market,
                lineName=market, outcomeName=pick, odds=1.5, **kw)


def test_popular_picks_count_coupons_before_kickoff_only():
    db = sqlite3.connect(":memory:")
    db.executescript(c.SCHEMA)
    builder = leg("f9", "Bet Builder", "tak", legs=[dict(name="Mecz", outcomeName="1"), dict(name="Liczba goli", outcomeName="+1.5")])
    s.save(db, "t", "1", 1, slip(500, leg("f1", "Mecz", "1"), leg("f2", "Mecz", "2", "01"), builder))
    s.save(db, "t", "2", 2, slip(150, leg("f1", "Mecz", "1")))
    s.save(db, "t", "3", 3, slip(20, leg("f1", "Mecz", "1")))  # za niski kurs laczny
    rows = s.popular(db, datetime(2026, 12, 3, tzinfo=timezone.utc), 100)
    assert [r[:4] for r in rows] == [(2, "f1", "Mecz", "1"), (1, "f9", "Bet Builder", "Mecz: 1; Liczba goli: +1.5")]
    assert db.execute("SELECT stake FROM inspiracje_coupons WHERE number='1'").fetchone() == (2.0,)
