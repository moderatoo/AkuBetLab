import sys
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import api
import collect as c


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(c, "DATA", tmp_path)
    api.legs_at.cache_clear()
    now = datetime.now(timezone.utc)
    db = c.connect()
    with db:
        for i, hours in enumerate((-1, 5, 6), 1):  # f1 juz sie zaczal
            db.execute("INSERT INTO matches VALUES(?,?,?,?,?)", (f"f{i}", "E0", c.iso(now + timedelta(hours=hours)), "H", "A"))
            db.executemany("INSERT INTO sts_odds VALUES(?,?,'Mecz','',?,?)",
                           [(c.iso(now), f"f{i}", k, v) for k, v in {"1": 2.0, "X": 3.4, "2": 3.6}.items()])
    db.close()
    yield TestClient(api.app, base_url="http://127.0.0.1", headers={"origin": "http://127.0.0.1"})
    api.legs_at.cache_clear()


def slip(*picks, stake=2, **kw):
    return dict(**kw, stake=stake, picks=[dict(match=m, market="Mecz", pick=p) for m, p in picks])


def test_slip_is_priced_from_database_and_saved(client):
    assert {x["match"] for x in client.get("/api/legs").json()} == {"f2", "f3"}
    r = client.post("/api/slip", json=slip(("f2", "1"), ("f3", "2"))).json()
    assert r["odds"] == pytest.approx(7.2) and r["win"] == pytest.approx(7.2 * 2 * 0.88)
    assert client.get("/api/coupons").json() == []  # sama wycena niczego nie zapisuje
    assert client.post("/api/coupons", json=slip(("f2", "1"), ("f3", "2"), mode="online")).status_code == 201
    [k] = client.get("/api/coupons").json()
    assert (k["mode"], k["style"], k["won"]) == ("online", "wlasny", None) and [x["hit"] for x in k["picks"]] == [None, None]


def test_odds_history_shows_only_changes(client):
    assert {x["first"] for x in client.get("/api/legs").json()} == {None}  # jedna zbiorka
    db = c.connect()
    with db:
        for hours, odds in ((30, 2.5), (20, 2.5), (10, 2.2)):
            db.execute("INSERT INTO sts_odds VALUES(?,'f2','Mecz','','1',?)", (c.iso(datetime.now(timezone.utc) - timedelta(hours=hours)), odds))
    db.close()
    api.legs_at.cache_clear()
    assert {(x["match"], x["pick"]): x["first"] for x in client.get("/api/legs").json() if x["first"]} == {("f2", "1"): 2.5}
    h = client.get("/api/history", params=dict(match="f2", market="Mecz", pick="1")).json()
    assert [x["odds"] for x in h] == [2.5, 2.2, 2.0] and h[0]["ts"] < h[1]["ts"] < h[2]["ts"]


def test_typed_result_settles_coupon_only_after_the_match(client):
    client.post("/api/coupons", json=slip(("f2", "1"), ("f3", "2"), mode="offline"))
    score = dict(match="f2", home=0, away=1)
    assert client.post("/api/results", json=score).status_code == 409
    db = c.connect()
    with db:
        db.execute("UPDATE matches SET kickoff = '2026-01-01T15:00:00Z' WHERE id = 'f2'")
    db.close()
    assert client.post("/api/results", json=score).status_code == 200
    [k] = client.get("/api/coupons").json()
    assert (k["won"], k["paid"]) == (0, 0) and [x["score"] for x in k["picks"] if x["match"] == "f2"] == ["0-1"]


def test_match_that_was_not_played_counts_as_odds_one(client):
    for picks in ((("f2", "1"), ("f3", "2")), (("f2", "1"),)):
        client.post("/api/coupons", json=slip(*picks, mode="offline"))
    void = lambda on: client.post("/api/void", json=dict(match="f2", void=on)).status_code
    assert void(True) == 409  # termin jeszcze nie minal
    db = c.connect()
    with db:
        db.execute("UPDATE coupons SET legs = REPLACE(legs, '\"kickoff\": \"2', '\"kickoff\": \"1')")
        db.execute("UPDATE matches SET kickoff = '2026-01-01T15:00:00Z' WHERE id = 'f3'")
    db.close()
    assert void(False) == 409 and void(True) == 200
    single, double = client.get("/api/coupons").json()
    assert (single["won"], single["paid"]) == (1, 2)  # zwrot calej stawki
    assert (double["won"], double["odds"]) == (None, 3.6) and [x["void"] for x in double["picks"] if x["match"] == "f2"] == [True]
    client.post("/api/results", json=dict(match="f3", home=0, away=1))
    assert client.get("/api/coupons").json()[1]["paid"] == pytest.approx(3.6 * 2 * .88)
    assert client.get("/api/stats").status_code == 200
    assert void(False) == 200  # cofniecie: znow czekamy na mecz
    single, double = client.get("/api/coupons").json()
    assert (single["won"], double["won"], double["odds"]) == (None, None, pytest.approx(7.2))


def test_odds_are_checked_again_for_the_slip(client, monkeypatch):
    feed, opened = {"f2": [("Mecz", "", k, v) for k, v in {"1": 1.9, "X": 3.4, "2": 4.0}.items()], "f3": []}, []

    class Feed:
        def __enter__(self): opened.append(1)
        def __exit__(self, *a): pass
    monkeypatch.setattr(c, "open_feed", Feed)
    monkeypatch.setattr(c, "read_feed", lambda ws, fid: fid)
    monkeypatch.setattr(c, "parse_sts_feed", lambda data, fid: feed[fid])
    before = {x["match"]: x for x in client.get("/api/legs").json()}
    db = c.connect()
    with db:  # zbiorka sprzed 13 godzin: typ sprawdzony teraz i tak mozna zagrac
        db.execute("UPDATE sts_odds SET ts = ?", (c.iso(datetime.now(timezone.utc) - timedelta(hours=13)),))
    db.close()
    assert client.post("/api/slip", json=slip(("f2", "1"))).status_code == 409
    r = client.post("/api/odds", json=slip(("f2", "1"), ("f3", "1"))).json()
    assert r == dict(failed=0, odds={"f2|Mecz|1": 1.9, "f3|Mecz|1": None})  # f3 wstrzymany, wiec znika
    after = {x["match"]: x for x in client.get("/api/legs").json()}
    assert set(after) == {"f2"} and after["f2"]["ts"] >= before["f2"]["ts"]
    assert client.post("/api/slip", json=slip(("f2", "1"))).json()["odds"] == 1.9
    client.post("/api/odds", json=slip(("f2", "1")))
    assert len(opened) == 1  # przed uplywem 20 sekund nie pytamy STS ponownie
    db = c.connect()
    with db:
        db.execute("UPDATE sts_checked SET ts = ?", (c.iso(datetime.now(timezone.utc) - timedelta(minutes=1)),))
    db.close()

    def broken():
        raise OSError
    monkeypatch.setattr(c, "open_feed", broken)
    assert client.post("/api/odds", json=slip(("f2", "1"))).json() == dict(failed=1, odds={"f2|Mecz|1": 1.9})  # awaria nie kasuje kursu


def test_proposals_need_agreement_of_sources(client):
    assert client.get("/api/proposals").json() == []


def test_simulator_coupons_stay_out_of_history(client):
    cid = client.post("/api/coupons", json=slip(("f2", "1"), mode="offline")).json()["id"]
    db = c.connect()
    with db:
        db.execute("UPDATE coupons SET mode = 'symulator', style = 'rozsadny'")
    db.close()
    assert client.get("/api/coupons").json() == []
    assert [x["id"] for x in client.get("/api/coupons?simulator=true").json()] == [cid]
    assert client.get("/api/simulator").json()[0]["coupons"] == 1
    assert client.get("/api/simulator?mine=true").json() == []
    assert client.post("/api/sts", json={"picks": [{"match": "f0", "market": "Mecz", "pick": "1"}]}).status_code == 409  # nieznany mecz, bez pytania STS
    assert set(client.get("/api/proposals/why").json()) == {"candidates", "one", "ready", "prosoccer", "need"}


def test_coupon_can_be_deleted(client):
    cid = client.post("/api/coupons", json=slip(("f2", "1"), mode="online")).json()["id"]
    assert client.delete(f"/api/coupons/{cid}", headers={"origin": "https://zla-strona.pl"}).status_code == 403
    assert client.delete(f"/api/coupons/{cid}", headers={"origin": "http://127.0.0.1"}).status_code == 200
    assert client.get("/api/coupons").json() == [] and client.delete(f"/api/coupons/{cid}").status_code == 404


def test_collect_runs_once_and_reports_failures(client, tmp_path, monkeypatch):
    code = "import time; print('[ok]   mecze STS: 3'); print('[BLAD] Zulubet: OSError: x', flush=True); time.sleep(1); raise SystemExit(1)"
    monkeypatch.setattr(api, "COLLECT", [sys.executable, "-c", code])
    monkeypatch.setattr(api, "CACHE", tmp_path)
    monkeypatch.setattr(api, "job", None)
    assert client.post("/api/zbiorka", headers={"origin": "https://zla-strona.pl"}).status_code == 403
    assert client.post("/api/zbiorka", headers={"origin": ""}).status_code == 403
    assert client.get("/api/zbiorka").json()["running"] is False
    assert client.post("/api/zbiorka").json()["running"] is True
    first = api.job
    client.post("/api/zbiorka")
    assert api.job is first
    first.wait(10)
    s = client.get("/api/zbiorka").json()
    assert (s["running"], s["done"], s["failed"]) == (False, 2, ["Zulubet"])


def test_bad_slips_and_foreign_host_are_rejected(client):
    assert client.post("/api/coupons", json=slip(("f1", "1"), mode="offline")).status_code == 409
    assert client.post("/api/coupons", json=slip(("f2", "1"), ("f2", "X"), mode="offline")).status_code == 422
    assert client.post("/api/coupons", json=slip(("f2", "1"), mode="offline", stake=-5)).status_code == 422
    assert client.get("/api/legs", headers={"host": "zla-strona.pl"}).status_code == 400


def test_automation_is_validated_and_saved(client, tmp_path, monkeypatch):
    calls = []
    state = dict(exists=True, enabled=True, running=False, times=["10:00"], next=None)
    monkeypatch.setattr(api, "WINDOWS", False)
    assert client.get("/api/automation").json()["supported"] is False and api.schedule("-Show")["exists"] is False
    monkeypatch.setattr(api, "WINDOWS", True)
    monkeypatch.setattr(api, "schedule", lambda *a: calls.append(a) or state)
    monkeypatch.setattr(api, "CACHE", tmp_path)
    (tmp_path / "harmonogram.log").write_text("2026-12-04 10:00:01\n[BLAD] Zulubet: x\n[ok]   symulator: brak\n", "utf-8")
    a = client.get("/api/automation").json()
    assert (a["inspiracje"], a["coupons"], a["times"]) == (60, 1, ["10:00"])
    assert a["last"] == dict(at="2026-12-04T10:00:01", finished=True, failed=["Zulubet"])
    new = dict(enabled=False, times=["17:30", "09:00", "17:30"], inspiracje=0, simulator=True, coupons=3, stake=5, off=["tasiemiec"])
    for bad in (dict(times=["25:00"]), dict(times=["10:00 -Off"]), dict(times=[]), dict(inspiracje=500), dict(off=["x"]), dict(stake=0)):
        assert client.put("/api/automation", json=new | bad).status_code == 422
    assert client.put("/api/automation", json=new, headers={"origin": "https://zla-strona.pl"}).status_code == 403
    assert calls == [("-Show",)]
    assert client.put("/api/automation", json=new).status_code == 200
    assert calls[2] == ("-Times", "09:00,17:30", "-Off")
    a = client.get("/api/automation").json()
    assert (a["inspiracje"], a["coupons"], a["stake"], a["off"]) == (0, 3, 5, ["tasiemiec"])
    state["exists"] = False
    calls.clear()
    client.put("/api/automation", json=new)
    assert calls == [("-Show",)]  # zapis symulatora nie zaklada usunietego zadania
    client.put("/api/automation", json=new | dict(create=True))
    assert calls[1][0] == "-Times"
    client.delete("/api/automation")
    assert calls[2] == ("-Remove",)


def test_changes_come_from_backlog(client):
    rows = client.get("/api/changes").json()
    assert len(rows) > 10 and rows[0]["day"] >= rows[-1]["day"]
    assert rows[0]["version"] == client.get("/api/status").json()["version"] != "?"


def test_messages_follow_page_language(client):
    en = client.post("/api/chat", json=dict(messages=[dict(role="assistant", text="x")]), headers={"accept-language": "en"})
    assert en.json()["detail"] == "The last message must be yours."
    uk = client.post("/api/coupons", json=dict(picks=[], stake=2, mode="offline"), headers={"accept-language": "uk"})
    pl = client.post("/api/coupons", json=dict(picks=[], stake=2, mode="offline"))
    assert uk.status_code == pl.status_code


def test_every_message_has_translations():
    import api
    for pl, (en, uk) in api.MESSAGES.items():
        assert pl.count("{}") == en.count("{}") == uk.count("{}"), pl


def test_coupon_can_be_edited(client):
    cid = client.post("/api/coupons", json=slip(("f2", "1"), ("f3", "2"), mode="offline")).json()["id"]
    k = client.get("/api/coupons").json()[0]
    m = k["picks"][0]["match"]
    assert client.put(f"/api/coupons/{cid}", json={"stake": 5, "mode": "online", "odds": {}}).status_code == 422
    assert client.put(f"/api/coupons/{cid}", json={"stake": 5, "mode": "online", "odds": {m: 2.5}}).status_code == 200
    e = client.get("/api/coupons").json()[0]
    assert (e["stake"], e["mode"], e["style"], e["odds"], len(e["picks"])) == (5, "online", "wlasny", 2.5, 1)
    assert client.put("/api/coupons/999", json={"stake": 5, "mode": "online", "odds": {m: 2}}).status_code == 404
