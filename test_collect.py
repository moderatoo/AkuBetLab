import sqlite3
from datetime import date, datetime, timezone

import pytest

import collect as c

KO = datetime(2026, 12, 5, 14, 30, tzinfo=timezone.utc)


@pytest.mark.parametrize("sts, other", [
    (("Bayern Monachium", "SC Paderborn"), ("Bayern Munich", "Paderborn")),
    (("RB Lipsk", "FSV Mainz"), ("RB LEIPZIG", "MAINZ")),
    (("FC Augsburg", "FC Koeln"), ("AUGSBURG", "FC KOLN")),
    (("Bayer Leverkusen", "Borussia Monchengladbach"), ("Leverkusen", "M'gladbach")),
    (("Hull City", "Nottingham"), ("Hull", "Nott'm Forest")),
    (("Newcastle", "Manchester United"), ("Newcastle", "Man United")),
    (("Barcelona", "Atletico Madryt"), ("Barcelona", "Ath Madrid")),
    (("GKS Katowice", "Legia Warszawa"), ("KATOWICE", "LEGIA WARSAWA")),
    (("Motor Lublin", "Lech Poznań"), ("LUBLIN", "LECH POZNAN")),
    (("Frosinone", "Inter Mediolan"), ("FROSINONE", "INTER MILAN")),
    (("Toulouse FC", "PSG"), ("Toulouse", "Paris SG")),
])
def test_same_match(sts, other):
    m = [dict(id="f1", league="X", kickoff=KO, home=sts[0], away=sts[1])]
    assert c.find_match(m, "X", KO, *other) == "f1"


def test_different_match_at_same_time():
    m = [dict(id="f1", league="X", kickoff=KO, home="RC Lens", away="Le Havre AC"),
         dict(id="f2", league="X", kickoff=KO, home="AS Monaco", away="Angers SCO")]
    assert c.find_match(m, "X", KO, "PARIS FC", "LE MANS") is None
    assert c.find_match(m, "Y", KO, "LENS", "LE HAVRE") is None
    assert c.find_match(m, "X", KO, "LENS", "LE HAVRE") == "f1"


def test_match_outside_our_leagues_needs_strong_names():
    m = [dict(id="f1", league="Liga Mistrzów", kickoff=KO, home="Aston Villa", away="PSG"),
         dict(id="f2", league="Elite League U21", kickoff=KO, home="Al-Hilal Riyadh U21", away="Al-Watan FC U21"),
         dict(id="f3", league="E0", kickoff=KO, home="Arsenal", away="Chelsea")]
    assert c.find_match(m, None, KO, "ASTON VILLA", "PARIS SG") == "f1"
    assert c.find_match(m, None, KO, "AL HILAL", "AL WATAN") is None  # pierwsze druzyny to nie U21
    assert c.find_match(m, None, KO, "ARSENAL", "CHELSEA") is None  # mecz z naszej ligi wymaga podania ligi


def test_sts_feed_keeps_only_whole_open_lines():
    def total(n, over, **kw):
        return {"o": {"12": {"O": over, "n": f"+{n}"}, "13": {"O": 2.0, "n": f"-{n}"}}, **kw}
    names = {"1": {"n": "Mecz", "o": {"1": {"n": "1"}, "2": {"n": "X"}, "3": {"n": "2"}}},
             "25": {"n": "Liczba goli"}, "9": {"n": "Rzut karny", "o": {"1": {"n": "tak"}}}}
    result = {"l": {"1": {"o": {"1": {"O": 1.8}, "2": {"O": 3.7}, "3": {"O": 4.6}}}}}
    lines = {"a": total(2.5, 1.85), "b": total(1.5, 1.3, s=1), "c": {"o": {"12": {"O": 3, "n": "+3.5"}}}, "d": None,
             "e": {"o": {"12": {"O": 1.5, "n": "+4.5"}, "13": {"O": 2, "n": "-5.5"}}},
             "f": {"o": {"12": {"O": 1.5, "n": "+4.5"}, "13": {"O": 2, "n": "+4.5"}}}}
    data = {"B": {"S": {"1": {"m": names}}}, "P": {
        "1m7": {"f": "f1", "m": {"1": result, "25": {"l": lines}, "9": {"l": {"1": {"o": {"1": {"O": 3}}}}}, "8": None}},
        "16m7": {"f": "f1", "m": {"1": result}}, "1m8": {"f": "f2", "m": {"1": result}}}}
    assert c.parse_sts_feed(data, "f1") == [
        ("Mecz", "", "1", 1.8), ("Mecz", "", "X", 3.7), ("Mecz", "", "2", 4.6),
        ("Liczba goli", "2.5", "+2.5", 1.85), ("Liczba goli", "2.5", "-2.5", 2.0)]


def test_feed_read_has_total_time_limit(monkeypatch):
    clock = iter(range(0, 100, 5))
    monkeypatch.setattr(c.time, "monotonic", lambda: next(clock))

    class Chatty:
        def send(self, msg): pass
        def recv(self, timeout): return '{"t":5}'
    with pytest.raises(TimeoutError):
        c.read_feed(Chatty(), "f1")


def test_forecast_pages():
    cells = "".join(f'<td class="prob prediction_full" style="x">{p}%</td>' for p in (54, 26, 20))
    zulu = ("<script>mf_usertime('12/05/2026, 14:30');</script></td><td><img src=\"x\" class=\"flags flag-de\" title=\"Liga\"> "
            f'<span class="m3"><a href="m.html">Leverkusen - M&#039;gladbach</a></span></td>{cells}</tr><tr style="x"><td>')
    assert c.parse_zulubet(zulu) == [(KO, "Leverkusen", "M'gladbach", (54, 26, 20))]
    values = "".join(f"<div class='coefbox'><div class='value r{p}'>{p}</div></div>" for p in (38, 19, 43, 17, 39, 44, 92, 64, 40, 61, 39))
    names = "".join(f"<div class='name'><a href='x'>{n}</a></div>" for n in ("Termalica", "Jagiellonia"))
    stat = f"<div class='match' id='1'><div class='marker'>&nbsp;</div>2026-12-05 15:30</div>{names}{values}<div class='value'>7</div>"
    assert c.parse_statarea(stat) == [(KO, "Termalica", "Jagiellonia", (38, 19, 43, 92, 64, 40, 61))]


def test_last_forecast_before_kickoff_stays(monkeypatch):
    db = sqlite3.connect(":memory:")
    db.executescript(c.SCHEMA)
    db.execute("INSERT INTO matches VALUES('f1','E0',?,'Arsenal','Chelsea')", (c.iso(KO),))
    monkeypatch.setattr(c, "fetch", lambda url: url)

    def run(ts, p):
        c.collect_forecasts(db, ts, "zulubet", "{}", lambda page: [(KO, "ARSENAL", "CHELSEA", p)], 1)
        return db.execute("SELECT p1, btts FROM forecasts").fetchall()
    assert run("2026-12-04T10:00:00Z", (50, 30, 20)) == [(50, None)]
    assert run("2026-12-05T10:00:00Z", (55, 25, 20)) == [(55, None)]
    assert run("2026-12-05T11:00:00Z", (57, 6, 3)) == [(55, None)]  # suma daleka od 100
    assert run("2026-12-05T15:00:00Z", (99, 1, 0)) == [(55, None)]  # mecz juz trwa


def prosoccer_row(p1="74", score="-"):
    cells = ["PL1", "13:45", "CRACOVIA&nbsp;-&nbsp;WIDZEW LODZ", p1, "20", "6", "a1",
             "2.30", "3.30", "2.80", "3-0", "2-0", "41", "59", score]
    page = "<tr>" + "".join(f"<td>{x}</td>" for x in cells) + "</tr>"
    return c.parse_prosoccer(page, date(2026, 12, 5))[0]


def test_prosoccer_row():
    r = prosoccer_row(score="2 - 1")
    assert (r["home"], r["away"], r["p1"], r["under25"], r["over25"], r["score"]) == \
        ("CRACOVIA", "WIDZEW LODZ", 74, 41, 59, "2-1")


def test_prediction_is_frozen_after_kickoff():
    db = sqlite3.connect(":memory:")
    db.executescript(c.SCHEMA)
    c.save_prosoccer(db, "2026-12-04T10:00:00Z", prosoccer_row("70"), "f1")
    c.save_prosoccer(db, "2026-12-05T10:00:00Z", prosoccer_row("74"), "f1")
    c.save_prosoccer(db, "2026-12-06T10:00:00Z", prosoccer_row("99", "2 - 1"), None)
    assert db.execute("SELECT p1, score, match_id, ts FROM prosoccer").fetchall() == \
        [(74, "2-1", "f1", "2026-12-05T10:00:00Z")]


def test_market_time_is_converted_from_uk():
    page = "Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA\nE0,15/08/2026,15:00,A,B,2,3,4\n"
    [r] = c.parse_market(page)
    assert r["kickoff"].hour == 14 and r["Avg"] == (2, 3, 4, None, None)


def test_daily_collects_even_when_inspiracje_fails(tmp_path, monkeypatch):
    import inspiracje
    def boom(db, limit):
        raise RuntimeError("awaria")
    done = []
    monkeypatch.setattr(c, "DATA", tmp_path)
    monkeypatch.setattr(inspiracje, "download", boom)
    monkeypatch.setattr(c, "collect", lambda: done.append(1) or 0)
    assert c.daily() == 1 and done == [1]
    c.save_settings(c.connect(), c.SETTINGS | dict(inspiracje=0))
    assert c.daily() == 0 and done == [1, 1]  # wylaczone Inspiracje nie sa pytane


def test_statarea_scores_count_only_90_minutes():
    row = ("<div class='match' id='1'><div>x</div>2026-12-03 21:00</div>"
           "<a href='https://www.statarea.com/match/info/A (Spain)/B (Spain)/2026-12-03' class='goals'>5</a><div class='name'><a href='#'>Zaragoza</a></div>"
           "<a href='https://www.statarea.com/match/info/A (Spain)/B (Spain)/2026-12-03' class='goals'>0</a>%s<div class='name'><a href='#'>Burgos</a></div>")
    [(_, home, away, score, path)] = c.parse_statarea_scores(row % "")
    assert (home, away, score, path) == ("Zaragoza", "Burgos", "5-0", "A (Spain)/B (Spain)/2026-12-03")
    assert c.parse_statarea_scores(row % "<div class='cancel'>aban</div>") == []
    assert c.within_90("<b>24'</b> X <b>90+3'</b> Y") and not c.within_90("<b>24'</b> X <b>104'</b> Y") and not c.within_90("brak przebiegu")
    assert not c.within_90("<b>24&prime;</b> X <b>104&prime;</b> Y") and not c.within_90("<b>24'</b> X AET")


def test_old_strefa_database_is_renamed():
    db = sqlite3.connect(":memory:")
    db.executescript("""CREATE TABLE strefa_coupons(number TEXT PRIMARY KEY); CREATE TABLE strefa_legs(number TEXT REFERENCES strefa_coupons(number));
        CREATE TABLE coupons(style TEXT, legs TEXT); CREATE TABLE settings(name TEXT PRIMARY KEY, value TEXT);
        INSERT INTO strefa_coupons VALUES('k1'); INSERT INTO coupons VALUES('popularne w strefie', '[{"strefa": 3, "za": ["Strefa"]}]');
        INSERT INTO settings VALUES('strefa', '20'), ('off', '["popularne w strefie"]');""")
    c.rename_strefa(db)
    c.rename_strefa(db)  # drugi raz nic nie psuje
    assert db.execute("SELECT * FROM inspiracje_coupons").fetchall() == [("k1",)]
    assert db.execute("SELECT * FROM coupons").fetchone() == ("popularne w inspiracjach", '[{"inspiracje": 3, "za": ["Inspiracje"]}]')
    assert dict(db.execute("SELECT * FROM settings")) == {"inspiracje": "20", "off": '["popularne w inspiracjach"]'}


def test_sts_events_build_betslip_entries():
    data = {"B": {"S": {"1": {"n": "Piłka Nożna", "m": {"1": {"n": "Mecz", "o": {"1": {"n": "1"}, "2": {"n": "X"}, "3": {"n": "2"}}}},
                              "C": {"1": {"n": "Anglia", "T": {"17": {"n": "Premier League",
                                    "FX": {"f9": {"H": {"n": "A"}, "A": {"n": "B"}, "t": "2026-12-13T14:00:00Z"}}}}}}}}},
            "P": {"1m5": {"f": "f9", "m": {"1": {"l": {"1": {"o": {"1": {"O": 3.1}, "2": {"O": 3.0}, "3": {"O": 2.4, "s": 1}}}}}}},
                  "16m5": {"f": "f9", "m": {}}}}
    got = c.sts_events(data, "f9", {("Mecz", "1"), ("Mecz", "2")})
    assert list(got) == [("Mecz", "1")]  # wstrzymany typ odpada
    e = got["Mecz", "1"]
    assert (e["id"], e["outcome"]["value"], e["match"]["name"], e["tournament"]["id"]) == ("1m5_1_1_1", 3.1, "A - B", "17")
