"""Etap 0: zbiera STS, ProSoccer i kursy rynkowe do lokalnej bazy SQLite."""
import csv
import gzip
import html
import io
import contextlib
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from pathlib import Path
from zoneinfo import ZoneInfo

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect as ws_connect

FROZEN = getattr(sys, "frozen", False)  # gotowa paczka z PyInstallera
CACHE = (Path(os.environ["LOCALAPPDATA"]) / "akubetlab" if "LOCALAPPDATA" in os.environ else  # logi, klucz AI, archiwa
         Path.home() / ("Library/Application Support/akubetlab" if sys.platform == "darwin" else ".local/share/akubetlab"))
# baza: obok kodu (poza gitem), a w paczce w folderze uzytkownika, zeby przetrwala wymiane programu
DATA = Path(os.environ.get("AKUBETLAB_DATA") or (CACHE if FROZEN else Path(__file__).resolve().parent) / "data")
HORIZON = timedelta(days=4)
MAX_BYTES = 20_000_000  # po rozpakowaniu; strona STS ma ok. 2,5 MB
UTC = timezone.utc
STS = "https://www.sts.pl"
STS_FEED = "wss://www.sts.pl/sbk/api/sbk"
PS = "https://www.prosoccer.gr/en/football/predictions/"
FD = "https://www.football-data.co.uk/"
ZULU = "https://www.zulubet.com/tips-{:%d-%m-%Y}.html"
STATAREA = "https://www.statarea.com/predictions/date/{}/competition"
STATAREA_MATCH = "https://www.statarea.com/match/info/"
# rozgrywki, w ktorych moze byc dogrywka
KNOCKOUT = re.compile("puchar|cup|copa|coupe|pokal|trophy|awans|spadek|bara|play|mistrz|europ|konferencj|libertadores|sudamericana|champions", re.I)

# kod football-data: (kraj STS, rozgrywki STS, kod ProSoccer)
LEAGUES = {
    "E0": ("1", "17", "ENP"), "SP1": ("31", "8", "ES1"), "D1": ("29", "35", "DE1"),
    "I1": ("30", "23", "IT1"), "F1": ("6", "34", "FR1"), "POL": ("46", "201", "PL1"),
    "E1": ("1", "18", "ENC"), "E2": ("1", "24", "EN1"), "E3": ("1", "25", "EN2"),
    "SC0": ("21", "36", "SCP"), "D2": ("29", "44", "DE2"), "I2": ("30", "53", "IT2"),
    "SP2": ("31", "54", "ES2"), "F2": ("6", "181", "FR2"), "N1": ("34", "37", "NL1"),
    "B1": ("32", "38", "BE1"), "P1": ("43", "237", "PT1"), "T1": ("45", "52", "TR1"), "G1": ("65", "184", "GR1"),
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS matches(
  id TEXT PRIMARY KEY, league TEXT, kickoff TEXT, home TEXT, away TEXT);
CREATE TABLE IF NOT EXISTS odds(
  ts TEXT, match_id TEXT REFERENCES matches(id), source TEXT,
  h REAL, d REAL, a REAL, over25 REAL, under25 REAL, PRIMARY KEY(ts, match_id, source));
CREATE TABLE IF NOT EXISTS sts_odds(
  ts TEXT, match_id TEXT REFERENCES matches(id), market TEXT, line TEXT, pick TEXT, odds REAL,
  PRIMARY KEY(ts, match_id, market, pick));
CREATE INDEX IF NOT EXISTS sts_odds_match ON sts_odds(match_id, market, pick, ts);
CREATE TABLE IF NOT EXISTS sts_checked(match_id TEXT PRIMARY KEY, ts TEXT);
CREATE TABLE IF NOT EXISTS prosoccer(
  day TEXT, league TEXT, home TEXT, away TEXT, kickoff TEXT, match_id TEXT, ts TEXT,
  p1 REAL, px REAL, p2 REAL, under25 REAL, over25 REAL, tip TEXT,
  o1 REAL, ox REAL, o2 REAL, score TEXT, PRIMARY KEY(day, league, home, away));
CREATE TABLE IF NOT EXISTS sts_popular(
  ts TEXT, event_id TEXT, title TEXT, pick TEXT, odds REAL, copies INTEGER,
  PRIMARY KEY(ts, event_id, pick));
CREATE TABLE IF NOT EXISTS forecasts(
  source TEXT, match_id TEXT REFERENCES matches(id), ts TEXT, p1 REAL, px REAL, p2 REAL,
  over15 REAL, over25 REAL, over35 REAL, btts REAL, PRIMARY KEY(source, match_id));
CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS results(match_id TEXT PRIMARY KEY, score TEXT);
CREATE TABLE IF NOT EXISTS inspiracje_coupons(
  number TEXT PRIMARY KEY, ts TEXT, placed TEXT, odds REAL, stake REAL, win REAL, position INTEGER);
CREATE TABLE IF NOT EXISTS inspiracje_legs(
  number TEXT REFERENCES inspiracje_coupons(number), n INTEGER, match_id TEXT, kickoff TEXT, sport TEXT, league TEXT,
  name TEXT, market TEXT, pick TEXT, odds REAL, PRIMARY KEY(number, n));
CREATE TABLE IF NOT EXISTS sts_tipsters(
  ts TEXT, player_id TEXT, name TEXT, accuracy INTEGER, followers INTEGER, copied INTEGER,
  PRIMARY KEY(ts, player_id));
"""


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept-Encoding": "gzip"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                stream = gzip.GzipFile(fileobj=r) if r.headers.get("Content-Encoding") == "gzip" else r
                body = stream.read(MAX_BYTES + 1)
                if len(body) > MAX_BYTES:
                    raise ValueError(f"za duza odpowiedz: {url}")
                return body.decode("utf-8-sig", "replace")
        except OSError:
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def text(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def num(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def iso(dt):
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


# Rynki, ktore da sie rozliczyc z samego wyniku po 90 minutach: nazwa STS -> dozwolone typy.
TOTAL = r"[+-]\d+\.5"
MARKETS = {
    "Mecz": "1|X|2", "Podwójna szansa": "1X|X2|12", "Liczba goli": TOTAL, "Obie drużyny - strzelą gola": "tak|nie",
    "1. drużyna - strzeli gola": "tak|nie", "2. drużyna - strzeli gola": "tak|nie",
    "1. drużyna - liczba goli": TOTAL, "2. drużyna - liczba goli": TOTAL,
}


# --- dopasowanie nazw druzyn ---

EXONYMS = {
    "madryt": "madrid", "monachium": "munich", "lipsk": "leipzig", "brema": "bremen",
    "mediolan": "milan", "rzym": "roma", "marsylia": "marseille", "koeln": "koln",
    "man": "manchester", "ath": "athletic", "atletico": "athletic", "psg": "paris",
    "wolves": "wolverhampton",
}
NOISE = {"fc", "sc", "ac", "as", "sv", "cf", "rc", "cd", "gks", "aj", "ogc", "losc", "tsg", "fsv", "vfb", "de", "la"}


def tokens(name):
    name = name.lower().replace("ł", "l").replace("ø", "o").replace("ß", "ss").replace("'", "")
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    words = [EXONYMS.get(w, w) for w in re.findall(r"[a-z0-9]+", name)]
    return [w for w in words if w not in NOISE] or words


def similarity(a, b):
    """Srednie podobienstwo slow krotszej nazwy do najlepszych slow dluzszej."""
    short, long = sorted((tokens(a), tokens(b)), key=len)
    if not short:
        return 0.0
    return sum(max(SequenceMatcher(None, s, w).ratio() for w in long) for s in short) / len(short)


def squad(name):
    """Oznaczenie druzyny mlodziezowej, kobiecej albo rezerw; pierwsza druzyna nie ma zadnego."""
    return frozenset(re.findall(r"\b(u\d\d|w|k|ii|b|women|kobiety)\b", name.lower().replace("(", " ").replace(")", " ")))


def find_match(matches, league, kickoff, home, away, everywhere=False):
    """Id meczu STS albo None. Godzina zaweza wybor, remis kandydatow = brak dopasowania.
    Bez ligi (None) szukamy wsrod meczow spoza LEAGUES, a z `everywhere` we wszystkich; nazwy musza wtedy zgadzac sie duzo lepiej."""
    scored = []
    low, both = (0.45, 1.3) if league else (0.75, 1.7)
    for m in matches:
        same = everywhere or (m["league"] == league if league else m["league"] not in LEAGUES)
        if same and abs(m["kickoff"] - kickoff) <= timedelta(hours=2):
            h, a = similarity(m["home"], home), similarity(m["away"], away)
            if min(h, a) >= low and h + a >= both and (
                    league or (squad(m["home"]) == squad(home) and squad(m["away"]) == squad(away))):
                scored.append((h + a, m["id"]))
    scored.sort(reverse=True)
    if not scored or (len(scored) > 1 and scored[0][0] - scored[1][0] < 0.1):
        return None
    return scored[0][1]


# --- parsery (czyste funkcje) ---

def parse_sts_fixtures(page):
    m = re.search(r'<script id="mweb2019-state" type="application/json">(.*?)</script>', page, re.S)
    if not m:
        raise ValueError("STS: brak stanu JSON, zmienila sie strona")
    countries = json.loads(m.group(1))["sbk-exporter-sports-ssr"]["B"]["S"]["1"]["C"]
    out = []
    for league, (country, comp, _) in LEAGUES.items():
        fixtures = countries.get(country, {}).get("T", {}).get(comp, {}).get("FX", {})
        for fid, f in fixtures.items():
            if f.get("ft") == "m" and re.fullmatch(r"f\d+", fid):  # id trafia do adresu URL
                out.append({"id": fid, "league": league, "home": f["H"]["n"].strip(), "away": f["A"]["n"].strip(),
                            "kickoff": datetime.fromisoformat(f["t"].replace("Z", "+00:00"))})
    if not out:
        raise ValueError("STS: zero meczow w obserwowanych ligach")
    return out


def parse_sts_feed(data, fid):
    """[(rynek, linia, typ, kurs)] z kanalu danych STS; tylko rynki z MARKETS, bez wstrzymanych i niepelnych linii."""
    names = data["B"]["S"]["1"]["m"]
    out = []
    for key, product in data["P"].items():
        if not key.startswith("1m") or product.get("f") != fid:  # inne produkty to np. SuperOferta i Bet Builder
            continue
        for mid, market in (product.get("m") or {}).items():
            meta = names.get(mid, {})
            allowed = MARKETS.get(meta.get("n"))
            if not allowed:
                continue
            for line in (market.get("l") or {}).values():
                if not line or line.get("s"):
                    continue
                picks = [(o.get("n") or meta.get("o", {}).get(i, {}).get("n") or "", o.get("O"))
                         for i, o in line["o"].items() if o and not o.get("s")]
                tag = picks[0][0][1:] if picks and allowed == TOTAL else ""
                expected = ["+" + tag, "-" + tag] if allowed == TOTAL else allowed.split("|")
                # dokladny komplet typow jednej linii, bo inaczej usuwanie marzy daje falszywe szanse
                if (sorted(n for n, _ in picks) == sorted(expected) and all(v and v > 1 for _, v in picks)
                        and all(re.fullmatch(allowed, n) for n, _ in picks)):
                    out += [(meta["n"], tag, n, float(v)) for n, v in picks]
    return out


def sts_events(data, fid, wanted):
    """Wpisy do kuponu na stronie STS (betslip-cache) dla typow [(rynek, typ)] jednego meczu.
    Ksztalt podpatrzony w kuponie STS; jesli STS go zmieni, trzeba poprawic tylko to miejsce."""
    S = data["B"]["S"]["1"]
    [(cid, country)] = S["C"].items()
    [(tid, league)] = country["T"].items()
    fx = league["FX"][fid]
    out = {}
    for key, product in data["P"].items():
        if not key.startswith("1m") or product.get("f") != fid:
            continue
        for mid, market in (product.get("m") or {}).items():
            meta = S["m"].get(mid, {})
            for lid, line in (market.get("l") or {}).items():
                for oid, o in ((line or {}).get("o") or {}).items():
                    name = o.get("n") or meta.get("o", {}).get(oid, {}).get("n") or ""
                    if (meta.get("n"), name) in wanted and o.get("O") and not o.get("s") and not line.get("s"):
                        out[meta["n"], name] = dict(
                            id=f"{key}_{mid}_{lid}_{oid}", productType=1, status="ACTIVE", isChecked=True, isFix=False,
                            sport=dict(id="1", code="pilka-nozna", name=S["n"]),
                            category=dict(id=cid, name=country["n"].strip()), tournament=dict(id=tid, name=league["n"].strip()),
                            match=dict(id=fid, name=f"{fx['H']['n'].strip()} - {fx['A']['n'].strip()}"),
                            market=dict(id=f"{key}_{mid}", name=meta["n"]), line=dict(id=f"{key}_{mid}_{lid}", name=meta["n"]),
                            outcome=dict(id=f"{key}_{mid}_{lid}_{oid}", name=name, value=float(o["O"]), gameChanger=False, superSub=False),
                            isRace=False, prematch=dict(gameStartTime=fx["t"]))
    return out


def sts_slip(picks):
    """Wpisy kuponu STS dla [(mecz, rynek, typ)] prosto z kanalu STS. Zwraca (wpisy, typy, ktorych nie ma w ofercie)."""
    by_match = {}
    for m, market, pick in picks:
        by_match.setdefault(m, set()).add((market, pick))
    found = {}
    with open_feed() as ws:
        for m, wanted in by_match.items():
            try:
                found |= {(m, *k): v for k, v in sts_events(read_feed(ws, m), m, wanted).items()}
            except (ValueError, KeyError, TypeError, AttributeError, TimeoutError):
                pass
    return [found[p] for p in picks if p in found], [p for p in picks if p not in found]


def parse_popular(page):
    out = []
    for chunk in re.split(r'(?=id="event-f\d+")', page)[1:]:
        event_id = re.match(r'id="event-(f\d+)"', chunk).group(1)
        chunk = chunk.split("</event-one-ticket>")[0]
        pick = re.search(r'aria-label="([^"]+) (\d+\.\d+)"', chunk)
        copies = re.search(r'copy-counter__number"[^>]*>\s*(\d+)', chunk)
        names = re.findall(r'event-details-common__team-name"[^>]*>(.*?)</div>', chunk, re.S)
        if pick and copies:
            out.append((event_id, " - ".join(map(text, names[:2])), html.unescape(pick.group(1)),
                        float(pick.group(2)), int(copies.group(1))))
    return out


def parse_tipsters(page):
    out = []
    for chunk in re.split(r'(?=id="player-[0-9a-f]+")', page)[1:]:
        chunk = chunk.split("</best-player-card>")[0]
        name = re.search(r'class="name"[^>]*>(.*?)</span>', chunk, re.S)
        acc = re.search(r'class="badge__label[^"]*"[^>]*>\s*(\d+)%', chunk)
        info = [int(x) for x in re.findall(r'other-info-value"[^>]*>\s*(\d+)', chunk)]
        if name and len(info) == 2:
            out.append((re.match(r'id="player-([0-9a-f]+)"', chunk).group(1), text(name.group(1)),
                        int(acc.group(1)) if acc else None, *info))
    return out


def parse_prosoccer(page, day):
    out = []
    for row in re.findall(r"<tr>.*?</tr>", page, re.S):
        c = [text(x) for x in re.findall(r"<td.*?</td>", row, re.S)]
        if len(c) != 15 or " - " not in c[2] or not re.fullmatch(r"\d\d:\d\d", c[1]):
            continue
        home, away = c[2].split(" - ", 1)
        score = re.fullmatch(r"(\d+) ?- ?(\d+)", c[14])
        out.append({
            "day": day.isoformat(), "league": c[0], "home": home, "away": away,
            "kickoff": datetime.fromisoformat(f"{day.isoformat()}T{c[1]}:00+00:00"),
            "p1": num(c[3]), "px": num(c[4]), "p2": num(c[5]), "tip": c[6].lstrip("abcdef"),
            "o1": num(c[7]), "ox": num(c[8]), "o2": num(c[9]), "under25": num(c[12]), "over25": num(c[13]),
            "score": f"{score[1]}-{score[2]}" if score else None})
    return out


def parse_zulubet(page):
    """[(poczatek, gospodarz, gosc, (p1, px, p2))]; godziny w UTC, przegladarka przelicza je dopiero skryptem."""
    out = []
    for row in page.split("mf_usertime('")[1:]:
        when = re.match(r"(\d\d/\d\d/\d{4}, \d\d:\d\d)'", row)
        row = row.split("</tr><tr style")[0]
        name = re.search(r'class="flags[^>]*>(.*?)</td>', row, re.S)
        p = re.findall(r'prediction_full"[^>]*>(\d+)%<', row)
        if when and name and len(p) == 3 and " - " in text(name[1]):
            out.append((datetime.strptime(when[1], "%m/%d/%Y, %H:%M").replace(tzinfo=UTC),
                        *text(name[1]).split(" - ", 1), tuple(map(float, p))))
    return out


def parse_statarea(page):
    """Jak parse_zulubet, ale po 1X2 takze +1.5, +2.5, +3.5 i obie strzela; godziny polskie."""
    out = []
    for row in page.split("<div class='match' id='")[1:]:
        when = re.search(r"</div>(\d{4}-\d\d-\d\d \d\d:\d\d)</div>", row)
        names = re.findall(r"<div class='name'><a[^>]*>(.*?)</a>", row)[:2]
        p = re.findall(r"<div class='value [a-z]\d+'>(\d+)</div>", row)
        if when and len(names) == 2 and len(p) == 11:  # 1 X 2, do przerwy 1 X 2, +1.5 +2.5 +3.5, obie strzela tak i nie
            p = list(map(float, p))
            out.append((datetime.fromisoformat(when[1]).replace(tzinfo=ZoneInfo("Europe/Warsaw")).astimezone(UTC),
                        *map(text, names), (*p[:3], *p[6:10])))
    return out


def parse_statarea_scores(page):
    """[(start, gospodarz, gosc, wynik, sciezka strony meczu)]; przelozone i przerwane pomijamy."""
    out = []
    for row in page.split("<div class='match' id='")[1:]:
        row = row.split("<div class='cmatch'>")[0]
        when = re.search(r"</div>(\d{4}-\d\d-\d\d \d\d:\d\d)</div>", row)
        names = re.findall(r"<div class='name'><a[^>]*>(.*?)</a>", row)[:2]
        goals = re.findall(r"match/info/([^']+)' class='goals'>(\d+)</a>", row)
        if when and len(names) == 2 and len(goals) == 2 and "class='cancel'" not in row:
            out.append((datetime.fromisoformat(when[1]).replace(tzinfo=ZoneInfo("Europe/Warsaw")).astimezone(UTC),
                        *map(text, names), f"{goals[0][1]}-{goals[1][1]}", html.unescape(goals[0][0])))
    return out


def within_90(page):
    """Czy przebieg meczu na pewno nie ma nic po 90. minucie. Gol w dogrywce musialby tu byc, brak przebiegu to brak pewnosci."""
    page = text(page)
    minutes = [int(x) for x in re.findall(r"(?<![\d+])(\d{1,3})(?:\s*\+\s*\d+)?\s*['’′´]", page)]
    extra = re.search(r"\b(AET|a\.e\.t|ET|extra time|penalty shoot|after penalties)\b", page)
    return bool(minutes) and max(minutes) <= 90 and not extra


def parse_market(page):
    """Nadchodzace mecze football-data; godziny sa w czasie brytyjskim."""
    out = []
    for r in csv.DictReader(io.StringIO(page)):
        league = "POL" if r.get("Country") == "Poland" else r.get("Div")
        if league not in LEAGUES or not r.get("Time"):
            continue
        local = datetime.strptime(f"{r['Date']} {r['Time']}", "%d/%m/%Y %H:%M")
        out.append({"league": league, "home": r.get("HomeTeam") or r["Home"], "away": r.get("AwayTeam") or r["Away"],
                    "kickoff": local.replace(tzinfo=ZoneInfo("Europe/London")).astimezone(UTC),
                    **{s: tuple(num(r.get(s + k)) for k in ("H", "D", "A", ">2.5", "<2.5")) for s in ("Avg", "Max")}})
    return out


# --- zapis ---

def connect():
    DATA.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DATA / "akubetlab.db", check_same_thread=False)  # FastAPI zmienia watek w trakcie zapytania
    rename_strefa(db)
    db.executescript(SCHEMA)
    return db


def rename_strefa(db):
    """Wczesniej Inspiracje nazywaly sie Strefa: tabele, glos zrodla, strategia i ustawienie."""
    db.execute("BEGIN IMMEDIATE")  # zbieranie i serwer moga otworzyc baze naraz
    try:
        tables = {n for n, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        if "strefa_coupons" in tables:
            db.execute("ALTER TABLE strefa_coupons RENAME TO inspiracje_coupons")
            db.execute("ALTER TABLE strefa_legs RENAME TO inspiracje_legs")
            if "coupons" in tables:
                db.execute("""UPDATE coupons SET style = replace(style, 'popularne w strefie', 'popularne w inspiracjach'),
                    legs = replace(replace(legs, '"strefa":', '"inspiracje":'), '"Strefa"', '"Inspiracje"')""")
        if "settings" in tables:
            db.execute("UPDATE OR REPLACE settings SET name = 'inspiracje' WHERE name = 'strefa'")
            db.execute("UPDATE settings SET value = replace(value, 'popularne w strefie', 'popularne w inspiracjach') WHERE name = 'off'")
        db.commit()
    except BaseException:
        db.rollback()
        raise


# ustawienia automatow z frontu; godziny zna tylko Harmonogram zadan Windows, bo kazdy komputer ma wlasny
SETTINGS = dict(inspiracje=60, simulator=True, coupons=1, stake=2, off=[])


def load_settings(db):
    return SETTINGS | {k: json.loads(v) for k, v in db.execute("SELECT name, value FROM settings") if k in SETTINGS}


def save_settings(db, values):
    with db:
        db.executemany("INSERT OR REPLACE INTO settings VALUES(?,?)", [(k, json.dumps(values[k])) for k in SETTINGS])


def load_matches(db):
    return [dict(id=i, league=lg, kickoff=datetime.fromisoformat(k.replace("Z", "+00:00")), home=h, away=a)
            for i, lg, k, h, a in db.execute("SELECT id, league, kickoff, home, away FROM matches")]


def collect_fixtures(db, ts, page):
    fixtures = parse_sts_fixtures(page)
    db.executemany("INSERT INTO matches VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kickoff=excluded.kickoff",
                   [(m["id"], m["league"], iso(m["kickoff"]), m["home"], m["away"]) for m in fixtures])
    # mecze pilkarskie z kuponow graczy, takze spoza naszych lig (puchary, Liga Mistrzow)
    extra = db.execute("""SELECT match_id, MAX(league), MAX(kickoff), MAX(name) FROM inspiracje_legs
        WHERE sport = 'Piłka Nożna' AND kickoff > ? AND match_id GLOB 'f[0-9]*' GROUP BY match_id""", (ts,)).fetchall()
    extra = [(i, lg, k, *name.split(" - ", 1)) for i, lg, k, name in extra
             if re.fullmatch(r"f\d+", i) and all(x.strip() for x in name.partition(" - "))]  # puste nazwy maja zaklady na mistrza
    db.executemany("INSERT OR IGNORE INTO matches VALUES(?,?,?,?,?)", extra)
    return f"{len(fixtures)} meczow z naszych lig, {len(extra)} z kuponow graczy"


def collect_inspirations(db, ts, page):
    popular, tipsters = parse_popular(page), parse_tipsters(page)
    if not popular or not tipsters:
        raise ValueError(f"zmienila sie strona? zdarzenia={len(popular)}, gracze={len(tipsters)}")
    db.executemany("INSERT OR REPLACE INTO sts_popular VALUES(?,?,?,?,?,?)", [(ts, *p) for p in popular])
    db.executemany("INSERT OR REPLACE INTO sts_tipsters VALUES(?,?,?,?,?,?)", [(ts, *t) for t in tipsters])
    return f"{len(popular)} popularnych zdarzen, {len(tipsters)} graczy"


def collect_market(db, ts):
    rows = parse_market(fetch(FD + "fixtures.csv")) + parse_market(fetch(FD + "new_league_fixtures.csv"))
    matches, missing, saved = load_matches(db), [], 0
    now = datetime.now(UTC)
    for r in rows:
        if r["kickoff"] <= now:
            continue
        mid = find_match(matches, r["league"], r["kickoff"], r["home"], r["away"])
        if not mid:
            missing.append(f"{r['league']} {r['home']} - {r['away']}")
            continue
        for source in ("Avg", "Max"):
            db.execute("INSERT OR REPLACE INTO odds VALUES(?,?,?,?,?,?,?,?)",
                       (ts, mid, "market_" + source.lower(), *r[source]))
        saved += 1
    return f"{saved} meczow, bez pary: {missing or 'brak'}"


def save_prosoccer(db, ts, r, mid):
    row = {**r, "kickoff": iso(r["kickoff"]), "mid": mid, "ts": ts}
    db.execute("""INSERT INTO prosoccer VALUES(:day,:league,:home,:away,:kickoff,:mid,:ts,
        :p1,:px,:p2,:under25,:over25,:tip,:o1,:ox,:o2,:score)
        ON CONFLICT(day,league,home,away) DO UPDATE SET
        score=COALESCE(excluded.score,score), match_id=COALESCE(excluded.match_id,match_id)""", row)
    # Prognoze odswiezamy tylko przed meczem; pozniej dopisujemy sam wynik.
    if row["kickoff"] > ts:
        db.execute("""UPDATE prosoccer SET ts=:ts,kickoff=:kickoff,p1=:p1,px=:px,p2=:p2,under25=:under25,
            over25=:over25,tip=:tip,o1=:o1,ox=:ox,o2=:o2
            WHERE day=:day AND league=:league AND home=:home AND away=:away""", row)


def collect_prosoccer(db, ts):
    today = datetime.now(UTC).date()
    pages = [("yesterday.html", today - timedelta(days=1)), ("", today)]
    pages += [(f"{today + timedelta(days=i):%A}.html", today + timedelta(days=i)) for i in range(1, 6)]
    matches, missing = load_matches(db), []
    by_code = {ps: league for league, (_, _, ps) in LEAGUES.items()}
    rows = []
    for path, day in pages:  # najpierw cala siec, potem zapis: otwarta transakcja blokuje zapis kuponow w przegladarce
        rows += [(day, r) for r in parse_prosoccer(fetch(PS + path), day)]
        time.sleep(1)
    for day, r in rows:
        league = by_code.get(r["league"])
        mid = find_match(matches, league, r["kickoff"], r["home"], r["away"])
        if league and not mid and day >= today:
            missing.append(f"{day} {r['league']} {r['home']} - {r['away']}")
        save_prosoccer(db, ts, r, mid)
    if not rows:
        raise ValueError("zero wierszy, zmienila sie strona")
    return f"{len(rows)} prognoz, bez pary w naszych ligach: {missing or 'brak'}"


def collect_forecasts(db, ts, source, url, parse, days):
    """Prognozy innych serwisow. Zostaje ostatnia sprzed meczu."""
    today = datetime.now(ZoneInfo("Europe/Warsaw")).date()
    matches, total, saved = load_matches(db), 0, {}
    for i in range(days):
        if i:
            time.sleep(4)
        for kickoff, home, away, p in parse(fetch(url.format(today + timedelta(days=i)))):
            total += 1
            if abs(sum(p[:3]) - 100) > 3:  # Zulubet miewa uszkodzone wiersze, np. 57/6/3
                continue
            mid = find_match(matches, None, kickoff, home, away, everywhere=True) if iso(kickoff) > ts else None
            if mid:
                saved[mid] = (source, mid, ts, *p, *[None] * (7 - len(p)))
    if not total:
        raise ValueError("zero wierszy, zmienila sie strona")
    db.executemany("INSERT OR REPLACE INTO forecasts VALUES(?,?,?,?,?,?,?,?,?,?)", saved.values())
    return f"{total} prognoz, {len(saved)} dla naszych meczow"


def feed_league(data):
    """'Austria, Bundesliga': sama nazwa rozgrywek bywa myląca."""
    [country] = data["B"]["S"]["1"]["C"].values()
    [league] = country["T"].values()
    return f"{country['n'].strip()}, {league['n'].strip()}"


def open_feed():
    return ws_connect(STS_FEED, origin=STS, user_agent_header="Mozilla/5.0", max_size=MAX_BYTES,
                      ping_interval=None)  # STS zrywa polaczenie po pingu biblioteki


def read_feed(ws, fid):
    topic = f"f_{fid}_pl"
    ws.send(json.dumps({"t": 1, "u": [{"s": topic, "n": 0}]}))
    deadline = time.monotonic() + 15
    while (left := deadline - time.monotonic()) > 0:
        head, _, body = ws.recv(timeout=left).partition("\n")
        head = json.loads(head)
        if head.get("s") == topic and head.get("f"):  # f = pelny stan, pozniej przychodza tylko zmiany
            return json.loads(body)
    raise TimeoutError(f"brak pelnego stanu {topic}")


def collect_sts_odds(db, ts):
    now = datetime.now(UTC)
    wanted = {x for x, in db.execute("SELECT DISTINCT match_id FROM inspiracje_legs")}  # te bierzemy niezaleznie od terminu
    todo = [m for m in load_matches(db) if now < m["kickoff"] and (m["kickoff"] < now + HORIZON or m["id"] in wanted)]
    saved, failed, ws, opened = [], [], None, contextlib.ExitStack()
    try:
        for m in todo:
            for _ in range(2):  # zerwane polaczenie: druga proba na nowym
                try:
                    ws = ws or opened.enter_context(open_feed())
                    data = read_feed(ws, m["id"])
                    rows = parse_sts_feed(data, m["id"])
                    league = m["league"] if m["league"] in LEAGUES else feed_league(data)
                    break
                except (OSError, WebSocketException, ValueError, KeyError, TypeError, AttributeError):  # takze timeout
                    rows = []
                    if ws:
                        ws.close()
                    ws = None
            if datetime.now(UTC) >= m["kickoff"]:
                continue  # zaczal sie w trakcie zbierania; nie mieszamy kursow live
            main = {(market, pick): odds for market, _, pick, odds in rows}
            if ("Mecz", "1") not in main:
                failed.append(f"{m['home']} - {m['away']}")
                continue
            saved.append((m["id"], league, rows, main))
            time.sleep(0.3)
    finally:
        opened.close()
    if failed and not saved:
        raise ValueError("nie odczytano zadnego kursu")
    for mid, league, rows, main in saved:  # zapis dopiero po calej sieci, jak w collect_prosoccer
        db.execute("UPDATE matches SET league = ? WHERE id = ?", (league, mid))
        db.executemany("INSERT OR REPLACE INTO sts_odds VALUES(?,?,?,?,?,?)", [(ts, mid, *r) for r in rows])
        db.execute("INSERT OR REPLACE INTO odds VALUES(?,?,'sts',?,?,?,?,?)", (
            ts, mid, *(main["Mecz", x] for x in "1X2"), *(main.get(("Liczba goli", x)) for x in ("+2.5", "-2.5"))))
    return f"{len(saved)}/{len(todo)} meczow, {sum(len(x[2]) for x in saved)} kursow, bez kursu: {failed or 'brak'}"


def refresh_odds(db, ids):
    """Sprawdza teraz w STS kursy kilku meczow (zwykle z kuponu). Zwraca id, ktorych nie udalo sie odczytac.
    Nowe kursy zastepuja te z ostatniej zbiorki, a godzine sprawdzenia trzyma sts_checked.
    ponytail: w historii kursu ginie przez to cena z samej zbiorki; osobna tabela zmian, gdyby zaczelo to przeszkadzac."""
    now = datetime.now(UTC)
    recent = {i for i, in db.execute("SELECT match_id FROM sts_checked WHERE ts > ?", (iso(now - timedelta(seconds=20)),))}
    todo = [m for m in load_matches(db) if m["id"] in ids and m["id"] not in recent and m["kickoff"] > now]
    got, failed = {}, {m["id"] for m in todo}
    try:
        if todo:
            with open_feed() as ws:
                for m in todo:
                    try:
                        rows = parse_sts_feed(read_feed(ws, m["id"]), m["id"])
                    except (ValueError, KeyError, TypeError, AttributeError):
                        continue
                    if datetime.now(UTC) < m["kickoff"]:
                        # bez kursu na mecz STS wstrzymal zaklady: typ ma zniknac, a nie zostac ze stara cena
                        got[m["id"]] = rows if any(r[0] == "Mecz" for r in rows) else []
                    failed.discard(m["id"])
                    time.sleep(0.1)
    except (OSError, WebSocketException):  # takze timeout; reszty juz nie probujemy
        pass
    with db:
        last = db.execute("SELECT MAX(ts) FROM sts_odds").fetchone()[0]
        for mid, rows in got.items():
            db.execute("DELETE FROM sts_odds WHERE ts = ? AND match_id = ?", (last, mid))
            db.executemany("INSERT INTO sts_odds VALUES(?,?,?,?,?,?)", [(last, mid, *r) for r in rows])
            db.execute("INSERT OR REPLACE INTO sts_checked VALUES(?,?)", (mid, iso(datetime.now(UTC))))
    return failed


def collect_scores(db, ts):
    """Wyniki ze Statarei dla meczow, ktorych nie ma ProSoccer (glownie puchary). Zaklad dotyczy 90 minut, a Statarea
    nie oznacza dogrywek, wiec mecz pucharowy bierzemy tylko z naszych kuponow i po sprawdzeniu przebiegu."""
    import ako
    ako.prepare(db)
    now = datetime.now(UTC)
    known = ako.load_scores(db)
    todo = {m["id"]: m for m in load_matches(db) if m["id"] not in known and now - timedelta(days=7) < m["kickoff"] < now - timedelta(hours=3)}
    ours = {x["match"] for legs, in db.execute("SELECT legs FROM coupons") for x in json.loads(legs)} & set(todo)
    warsaw = ZoneInfo("Europe/Warsaw")
    days = {todo[i]["kickoff"].astimezone(warsaw).date() for i in ours} | {now.astimezone(warsaw).date() - timedelta(days=1)}
    found, checked, unsure = {}, 0, 0
    for day in sorted(days):
        for kickoff, home, away, score, path in parse_statarea_scores(fetch(STATAREA.format(day))):
            mid = find_match(todo.values(), None, kickoff, home, away, everywhere=True)
            if not mid:
                continue
            league = todo[mid]["league"] or "puchar"  # bez nazwy rozgrywek zakladamy, ze dogrywka byla mozliwa
            if KNOCKOUT.search(league) or (mid in ours and league not in LEAGUES):
                if mid not in ours or checked >= 40:
                    continue
                time.sleep(3)
                checked += 1
                if not within_90(fetch(STATAREA_MATCH + urllib.parse.quote(path, safe="/+"))):
                    unsure += 1
                    continue
            found[mid] = score
        time.sleep(3)
    db.executemany("INSERT OR IGNORE INTO results VALUES(?,?)", found.items())  # wynik wpisany recznie zostaje
    return f"{len(found)} ze Statarei, niepewne (mozliwa dogrywka) {unsure}, na kuponach bez wyniku {len(ours - set(found))}"


def settle_coupons(db, ts):
    import ako  # ako importuje ten modul
    ako.prepare(db)
    ako.settle(db)
    return f"w grze {db.execute('SELECT COUNT(*) FROM coupons WHERE won IS NULL').fetchone()[0]}"


def simulate_coupons(db, ts):
    import ako
    if db.execute("SELECT MAX(ts) FROM sts_odds").fetchone()[0] != ts:
        raise ValueError("brak kursow z tej zbiorki")
    now = datetime.now(UTC)
    return f"nowe kupony: {', '.join(ako.simulate(db, now, ako.find_legs(db, now))) or 'brak'}"


def collect():
    db, ts, ok = connect(), iso(datetime.now(UTC)), True

    def step(name, fn, *args):
        nonlocal ok
        try:
            with db:  # kazde zrodlo to osobna transakcja; awaria jednego nie kasuje reszty
                print(f"[ok]   {name}: {fn(db, ts, *args)}", flush=True)
        except Exception as e:
            ok = False
            print(f"[BLAD] {name}: {type(e).__name__}: {e}", flush=True)

    try:
        lobby = fetch(STS + "/strefa-inspiracji/lobby")
    except OSError as e:
        ok, lobby = False, None
        print(f"[BLAD] STS: {e}")
    if lobby:
        step("mecze STS", collect_fixtures, lobby)
        step("Inspiracje", collect_inspirations, lobby)
    step("rynek", collect_market)
    step("ProSoccer", collect_prosoccer)
    step("Zulubet", collect_forecasts, "zulubet", ZULU, parse_zulubet, 2)  # dalszych dni nie publikuje
    step("Statarea", collect_forecasts, "statarea", STATAREA, parse_statarea, HORIZON.days + 1)
    step("kursy STS", collect_sts_odds)
    step("wyniki", collect_scores)
    step("kupony", settle_coupons)
    step("symulator", simulate_coupons)
    db.close()
    return 0 if ok else 1


def daily():
    """Harmonogram: najpierw kupony z Inspiracji, zeby ich mecze i typy weszly do tej samej zbiorki i symulatora."""
    import inspiracje  # inspiracje importuje ten modul
    bad = 0
    try:
        db = connect()
        if limit := load_settings(db)["inspiracje"]:
            bad = inspiracje.download(db, limit)
    except Exception as e:  # awaria Inspiracji nie moze zatrzymac zbierania
        bad = 1
        print(f"[BLAD] kupony z Inspiracji: {type(e).__name__}: {e}", flush=True)
    return collect() or bad


def status():
    db = connect()
    print(DATA / "akubetlab.db")
    for table in ("matches", "odds", "sts_odds", "prosoccer", "forecasts", "sts_popular", "sts_tipsters"):
        print(f"{table:13}", db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    for row in db.execute("SELECT source, COUNT(DISTINCT match_id), COUNT(DISTINCT ts), MAX(ts) FROM odds GROUP BY source"):
        print("kursy %s: %d meczow, %d zbiorek, ostatnia %s" % row)
    return 0


def main(args):
    if sys.stdout is None:  # pythonw z harmonogramu nie ma konsoli
        log = CACHE / "harmonogram.log"
        CACHE.mkdir(parents=True, exist_ok=True)
        sys.stdout = sys.stderr = open(log, "w", encoding="utf-8", buffering=1)
        print(datetime.now().isoformat(" ", "seconds"))
    sys.stdout.reconfigure(encoding="utf-8")
    return {"status": status, "codziennie": daily}.get("".join(args), collect)()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
