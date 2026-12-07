"""Kupony z Inspiracji STS: co powtarza sie w kuponach z wysokim kursem.

python inspiracje.py pobierz              do 60 nowych kuponow, po jednym co 3 sekundy
python inspiracje.py pobierz --ile 100
python inspiracje.py                      najczestsze typy w kuponach z kursem 100+ (tylko mecze przed startem)

Zapisujemy typy, kurs, stawke i miejsce na liscie najczesciej kopiowanych. Danych graczy nie zapisujemy.
"""
import argparse
import json
import re
import sys
import time
from datetime import datetime

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect as ws_connect

from ako import find_legs
from collect import MAX_BYTES, STS, UTC, connect, fetch, iso

LIST = ("https://social-api.sts.pl/api/inspiration-zone/tickets"
        "?pagination%5Bpage%5D={}&pagination%5BperPage%5D=50&sortBy=inspirationCount")
SLIPS = "wss://www.sts.pl/sbk/api/slips"
DELAY = 3        # sekundy miedzy zapytaniami
MAX_NEW = 200    # gorny limit na jedno uruchomienie


def parse_slip(slip):
    """(kupon, zdarzenia). Bet Builder to jedno zdarzenie z opisem skladowych."""
    s = slip["m5"]
    legs = []
    for n, o in enumerate(s["sbk"]["odds"]):
        pick = "; ".join(f"{x['name']}: {x['outcomeName']}" for x in o["legs"]) if o.get("legs") else o["outcomeName"]
        legs.append((n, o.get("fid"), o.get("startsAt"), o.get("sportName"), o.get("tournamentName"),
                     f"{o.get('homeName', '').strip()} - {o.get('awayName', '').strip()}",
                     o.get("marketName") if o.get("legs") else o.get("lineName") or o.get("marketName"), pick, float(o["odds"])))
    if not legs:
        raise ValueError("kupon bez zdarzen")
    return (s.get("time"), float(s["odds"]), float(s["stake"]) + float(s.get("stake_tax") or 0), s.get("potential_win")), legs


def new_numbers(db, limit):
    """Numery kuponow, ktorych nie mamy, od najczesciej kopiowanych."""
    have, out = {n for n, in db.execute("SELECT number FROM inspiracje_coupons")}, []
    for page in range(1, 11):
        data = json.loads(fetch(LIST.format(page)))["data"]
        for i, n in enumerate(data):
            if re.fullmatch(r"\d{10,25}", str(n)) and n not in have:
                have.add(n)
                out.append((n, (page - 1) * 50 + i + 1))
        if len(out) >= limit or len(data) < 50:
            break
        time.sleep(DELAY)
    return out[:limit]


def read_slip(ws, i, number):
    body = json.dumps({"action": "slip", "number": number})
    ws.send(json.dumps({"t": 2, "i": i, "u": "mybets-proxy.req"}) + "\n" + body)
    deadline = time.monotonic() + 15
    while (left := deadline - time.monotonic()) > 0:
        head, _, body = ws.recv(timeout=left).partition("\n")
        if json.loads(head).get("u") == "slips.rsp":
            data = json.loads(body)
            if data.get("number") == number:
                return data.get("slip")
    raise TimeoutError("brak odpowiedzi")


def save(db, ts, number, position, slip):
    head, legs = parse_slip(slip)
    with db:
        db.execute("INSERT OR REPLACE INTO inspiracje_coupons VALUES(?,?,?,?,?,?,?)", (number, ts, *head, position))
        db.executemany("INSERT OR REPLACE INTO inspiracje_legs VALUES(?,?,?,?,?,?,?,?,?,?)", [(number, *x) for x in legs])


def download(db, limit):
    """Przy pierwszej odmowie konczy; nie ponawia i nie omija blokad."""
    ts, saved, skipped = iso(datetime.now(UTC)), 0, 0
    try:
        todo = new_numbers(db, limit)
        print(f"Nowych kuponow: {len(todo)}, potrwa ok. {len(todo) * DELAY / 60:.0f} min", flush=True)
        if todo:
            with ws_connect(SLIPS, origin=STS, user_agent_header="Mozilla/5.0", max_size=MAX_BYTES,
                            ping_interval=None) as ws:  # STS zrywa polaczenie po pingu biblioteki
                ws.send(json.dumps({"t": 1, "b": {"slips.rsp": 0}}))
                for i, (number, position) in enumerate(todo, 1):
                    time.sleep(DELAY)
                    slip = read_slip(ws, i, number)
                    try:
                        save(db, ts, number, position, slip)
                        saved += 1
                    except (KeyError, TypeError, ValueError):  # ukryty albo nietypowy kupon
                        skipped += 1
    except (OSError, WebSocketException, ValueError, KeyError) as e:
        print(f"[STOP] {type(e).__name__}: {e}. Zapisano {saved}; sprobuj pozniej.")
        return 1
    print(f"Zapisano {saved}, pominieto {skipped}")
    return 0


def popular(db, now, min_odds):
    """[(liczba kuponow, mecz, rynek, typ, start, nazwa, liga, ostatni kurs z kuponu)] dla meczow przed startem."""
    return db.execute("""
        SELECT COUNT(DISTINCT l.number) AS c, l.match_id, l.market, l.pick, MAX(l.kickoff), l.name, l.league, l.odds, MAX(k.placed)
        FROM inspiracje_legs l JOIN inspiracje_coupons k USING(number)
        WHERE k.odds >= ? AND l.kickoff > ? GROUP BY l.match_id, l.market, l.pick
        ORDER BY c DESC, l.odds DESC""", (min_odds, iso(now))).fetchall()


def show(db, min_odds, top):
    now = datetime.now(UTC)
    n, avg = db.execute("""SELECT COUNT(*), AVG(c) FROM (SELECT COUNT(*) c FROM inspiracje_coupons k JOIN inspiracje_legs USING(number)
        WHERE k.odds >= ? GROUP BY number)""", (min_odds,)).fetchone()
    if not n:
        print("Brak kuponow. Uruchom: python inspiracje.py pobierz")
        return 1
    print(f"Kuponow z kursem {min_odds:.0f}+: {n}, srednio {avg:.0f} zdarzen\n")
    ours = {(x.match, x.market, x.pick): x for x in find_legs(db, now)}
    for c, mid, market, pick, kickoff, name, league, odds, _ in popular(db, now, min_odds)[:top]:
        when = datetime.fromisoformat(kickoff.replace("Z", "+00:00")).astimezone()
        x = ours.get((mid, market, pick))
        price = f"teraz {x.odds:5.2f}, cena {x.value - 1:+.1%} wg {x.src}" if x else "brak w naszych kursach"
        print(f"{c:3}x  {when:%d.%m %H:%M}  {name:38.38}  {market + ': ' + pick:36.36}  {odds:5.2f}  {price}  ({league})")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("akcja", nargs="?", choices=["pokaz", "pobierz"], default="pokaz")
    ap.add_argument("--ile", type=int, default=60)
    ap.add_argument("--kurs", type=float, default=100, help="najnizszy kurs laczny kuponu")
    ap.add_argument("--top", type=int, default=25)
    a = ap.parse_args()
    if not 1 <= a.ile <= MAX_NEW:
        ap.error(f"--ile od 1 do {MAX_NEW}")
    db = connect()
    return download(db, a.ile) if a.akcja == "pobierz" else show(db, a.kurs, a.top)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
