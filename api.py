"""Lokalny front: python api.py (otwiera http://127.0.0.1:8765). Dostepny tylko z tego komputera."""
import json
import mimetypes
import os
import re
import socket
import subprocess
import sys
import threading
import webbrowser
from contextlib import closing
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import ai
import ako
import stats
import stsokno
from websockets.exceptions import WebSocketException
import inspiracje
from collect import CACHE, FROZEN, UTC, connect, iso, load_matches, load_settings, refresh_odds, save_settings, sts_slip

HOST, PORT = "127.0.0.1", int(os.environ.get("AKUBETLAB_PORT", 8765))
ROOT = Path(__file__).resolve().parent
DIST = ROOT / "web" / "dist"
# numer wersji to pierwszy naglowek w dzienniku zmian, wiec nie da sie podbic jednego bez drugiego
VERSION = next(iter(re.findall(r"^### (\d+\.\d+\.\d+)\b", (ROOT / "BACKLOG.md").read_text("utf-8"), re.M)), "?")
WINDOWS = sys.platform == "win32"  # tylko tu jest automat; gdzie indziej kupony Inspiracji pobiera "Odswiez dane"
COLLECT = [sys.executable, *([] if FROZEN else [str(ROOT / "collect.py")]), "zbierz" if WINDOWS else "codziennie"]
AUTOMAT = Path(sys.executable).with_name("AkuBetLab automat.exe")  # w paczce: to samo bez okna konsoli
STEPS = 10  # tyle linii [ok] albo [BLAD] wypisuje collect.py

mimetypes.add_type("text/javascript", ".js")  # rejestr Windows potrafi podac text/plain i strona jest pusta
app = FastAPI(title="AkuBetLab")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=[HOST, "localhost"])  # obca strona nie podszyje sie pod ten adres

@app.middleware("http")
async def same_site(request, call_next):
    """Obca strona otwarta w tej samej przegladarce nie moze niczego zmienic ani uruchomic."""
    origin = urlsplit(request.headers.get("origin", "")).netloc  # przegladarka zawsze go wysyla; Host sprawdza TrustedHost
    if request.method not in ("GET", "HEAD") and (not origin or origin != request.headers.get("host")):
        return JSONResponse(dict(detail=translate("Żądanie z obcej strony.", request)), 403)
    response = await call_next(request)
    if not request.url.path.startswith("/assets/"):  # po aktualizacji przegladarka nie moze trzymac starej strony
        response.headers["Cache-Control"] = "no-cache"
    return response


Stake = Annotated[float, Field(ge=2, le=1000)]


class Pick(BaseModel):
    match: str
    market: str
    pick: str


class Slip(BaseModel):
    picks: list[Pick] = Field(min_length=1, max_length=50)
    stake: Stake = 2


class Play(Slip):
    mode: Literal["online", "offline"]
    style: Literal["rozsadny", "odwazny", "tasiemiec", "wlasny"] = "wlasny"


class Result(BaseModel):
    match: str
    home: int = Field(ge=0, le=30)
    away: int = Field(ge=0, le=30)


def get_db():
    with closing(connect()) as db:
        ako.prepare(db)
        yield db


DB = Annotated[object, Depends(get_db)]


def last_ts(db):
    return db.execute("SELECT MAX(ts) FROM sts_odds").fetchone()[0]


@lru_cache(maxsize=1)
def legs_at(ts, coupons):  # liczenie szans trwa ok. 2 s, a zmienia sie tylko po nowej zbiorce kursow albo kuponow
    with closing(connect()) as db:
        return ako.find_legs(db, datetime(2000, 1, 1, tzinfo=UTC))


@lru_cache(maxsize=1)
def legs_checked(ts, coupons, checked):
    with closing(connect()) as db:
        return ako.find_legs(db, datetime(2000, 1, 1, tzinfo=UTC), [i for i, _ in checked])


def current(db):
    now = iso(datetime.now(UTC))
    coupons = db.execute("SELECT COUNT(*) FROM inspiracje_coupons").fetchone()[0]
    ts = last_ts(db)
    legs = legs_at(ts, coupons)
    # mecze sprawdzone juz po zbiorce liczymy osobno, zeby nie liczyc wszystkiego co 30 sekund
    checked = tuple(db.execute("SELECT match_id, ts FROM sts_checked WHERE ts > ? ORDER BY match_id", (ts or "",)))
    if checked:
        ids = {i for i, _ in checked}
        legs = sorted([x for x in legs if x.match not in ids] + legs_checked(ts, coupons, checked), key=lambda x: -x.value)
    return [x for x in legs if x.kickoff > now]


def age(db):
    ts = last_ts(db)
    return (datetime.now(UTC) - datetime.fromisoformat(ts.replace("Z", "+00:00"))) / timedelta(hours=1) if ts else None


def need_fresh(db, ts=None):
    """Domyslnie patrzy na ostatnia zbiorke, a z `ts` na konkretny kurs."""
    ts = ts or last_ts(db)
    if not ts or ts < iso(datetime.now(UTC) - timedelta(hours=ako.MAX_AGE_H)):
        raise HTTPException(409, "Kursy są starsze niż 12 godzin albo ich brak. Kliknij „Odśwież dane”.")


def resolve(db, slip):
    """Typy z przegladarki zamienia na aktualne kursy z bazy; cen od klienta nie przyjmujemy."""
    known = {(x.match, x.market, x.pick): x for x in current(db)}
    picks = [known.get((p.match, p.market, p.pick)) for p in slip.picks]
    if None in picks:
        need_fresh(db)
        names = dict(db.execute("SELECT id, home || ' - ' || away FROM matches"))
        gone = ", ".join(names.get(p.match, p.match) for p, x in zip(slip.picks, picks) if not x)
        raise HTTPException(409, f"Teraz niedostępne w STS: {gone}. Mecz się zaczął albo STS wstrzymał ten kurs. Usuń typ albo chwilę poczekaj.")
    need_fresh(db, min(x.ts for x in picks))
    if len({x.match for x in picks}) < len(picks):
        raise HTTPException(422, "Na kuponie może być tylko jeden typ z danego meczu.")
    return picks


@app.get("/api/history")
def odds_history(db: DB, match: str, market: str, pick: str):
    return ako.history(db, match, market, pick)


@app.get("/api/status")
def status(db: DB):
    return dict(version=VERSION, age=age(db), stale_after=ako.MAX_AGE_H, matches=len({x.match for x in current(db)}))


@app.get("/api/legs")
def legs(db: DB):
    return [x._asdict() for x in current(db)]


@app.get("/api/rejected")
def rejected(db: DB):
    return [x._asdict() for x in ako.rejected(current(db))]


@app.get("/api/proposals/why")
def proposals_why(db: DB):
    return ako.shortage(current(db))


@app.get("/api/proposals")
def proposals(db: DB):
    need_fresh(db)
    return [dict(style=name, picks=[x._asdict() for x in picks]) for name, picks in ako.propose(current(db)).items()]


@app.get("/api/inspiracje")
def popular(db: DB, min_odds: Annotated[float, Query(ge=1)] = 100):
    ours = {(x.match, x.market, x.pick): x._asdict() for x in current(db)}
    rows = inspiracje.popular(db, datetime.now(UTC), min_odds)
    total = db.execute("SELECT COUNT(*) FROM inspiracje_coupons WHERE odds >= ?", (min_odds,)).fetchone()[0]
    keys = ("count", "match", "market", "pick", "kickoff", "name", "league", "odds")
    return dict(total=total, rows=[dict(zip(keys, r), ours=ours.get((r[1], r[2], r[3]))) for r in rows])


@app.post("/api/slip")
def price(db: DB, slip: Slip):
    picks = resolve(db, slip)
    return dict(picks=[x._asdict() for x in picks], **ako.summary(picks, slip.stake))


odds_lock = threading.Lock()


@app.post("/api/odds")
def check_odds(db: DB, slip: Slip):
    """Sprawdza w STS aktualne kursy typow z kuponu. Brak typu w odpowiedzi: zniknal z oferty."""
    if not last_ts(db):
        need_fresh(db)
    with odds_lock:
        failed = refresh_odds(db, {p.match for p in slip.picks})
    known = {(x.match, x.market, x.pick): x.odds for x in current(db)}
    return dict(failed=len(failed), odds={f"{p.match}|{p.market}|{p.pick}": known.get((p.match, p.market, p.pick)) for p in slip.picks})


@app.post("/api/sts")
def sts_basket(db: DB, slip: Slip):
    """Otwiera STS w osobnym oknie przegladarki i wpisuje tam kupon. Zaklad stawia uzytkownik."""
    now = datetime.now(UTC)
    upcoming = {m["id"] for m in load_matches(db) if m["kickoff"] > now}
    if any(p.match not in upcoming for p in slip.picks):  # do STS pytamy tylko o znane mecze przed startem
        raise HTTPException(409, "Część meczów z kuponu już się zaczęła albo ich nie znamy.")
    try:
        events, missing = sts_slip([(p.match, p.market, p.pick) for p in slip.picks])
    except OSError:
        raise HTTPException(502, "Nie udało się połączyć z STS.")
    if missing:
        raise HTTPException(409, f"Tych typów nie ma teraz w ofercie STS: {len(missing)}.")
    try:
        stsokno.fill(events, slip.stake)
    except (OSError, RuntimeError, WebSocketException) as e:
        raise HTTPException(502, str(e) if isinstance(e, RuntimeError) else "Nie udało się sterować oknem STS.")
    return dict(picks=len(events))


@app.get("/api/coupons")
def coupons(db: DB, simulator: bool = False):
    scores, void = ako.load_scores(db), ako.load_void(db)
    out = []
    for cid, ts, style, stake, odds, p, picks, won, paid, mode in db.execute(
            "SELECT id, ts, style, stake, odds, p, legs, won, paid, mode FROM coupons"
            " WHERE (mode = 'symulator') = ? ORDER BY id DESC", (simulator,)):
        picks = json.loads(picks)
        for x in picks:
            x["score"] = scores.get(x["match"])
            x["void"] = x["match"] in void
            x["hit"] = ako.hit(x["market"], x["pick"], *map(int, x["score"].split("-"))) if x["score"] else None
        out.append(dict(id=cid, ts=ts, mode=mode, style=style, stake=stake, odds=odds, p=p, picks=picks, won=won, paid=paid,
                        win=ako.payout(odds, stake)))
    return out


@app.get("/api/stats")
def statistics(db: DB):
    return stats.everything(db)


@app.get("/api/simulator")
def simulator(db: DB, mine: bool = False):
    if mine:  # razem, online, offline
        return sum((ako.simulation(db, m, n) for m, n in ((("online", "offline"), "razem"), ("online", None), ("offline", None))), [])
    return ako.simulation(db)


@app.post("/api/coupons", status_code=201)
def save(db: DB, slip: Play):
    picks = sorted(resolve(db, slip), key=lambda x: x.kickoff)
    return dict(id=ako.save_coupon(db, datetime.now(UTC), slip.style, slip.stake, picks, slip.mode))


@app.delete("/api/coupons/{cid}")
def delete(db: DB, cid: int):
    with db:
        if not db.execute("DELETE FROM coupons WHERE id = ?", (cid,)).rowcount:
            raise HTTPException(404, "Tego kuponu już nie ma.")
    return dict(ok=True)


class Edit(BaseModel):
    stake: Stake
    mode: Literal["online", "offline"]
    odds: dict[str, Annotated[float, Field(ge=1.01, le=1000)]] = Field(min_length=1, max_length=50)


@app.put("/api/coupons/{cid}")
def edit(db: DB, cid: int, e: Edit):
    with db:
        try:
            if not ako.edit_coupon(db, cid, e.stake, e.mode, e.odds):
                raise HTTPException(404, "Tego kuponu już nie ma.")
        except ValueError as x:
            raise HTTPException(409, str(x))
    return dict(ok=True)


@app.post("/api/results")
def result(db: DB, r: Result):
    """Wynik wpisany recznie, gdy zrodlo go nie podalo."""
    row = db.execute("SELECT kickoff FROM matches WHERE id = ?", (r.match,)).fetchone()
    if not row or row[0] > iso(datetime.now(UTC) - timedelta(minutes=100)):
        raise HTTPException(409, "Ten mecz jeszcze się nie skończył.")
    with db:
        ako.set_result(db, r.match, f"{r.home}-{r.away}")
    return dict(ok=True)


class Void(BaseModel):
    match: str
    void: bool


@app.post("/api/void")
def set_void(db: DB, v: Void):
    """Mecz sie nie odbyl. Liczy sie termin z kuponu, bo STS potrafi przesunac date meczu."""
    now = iso(datetime.now(UTC))
    if not any(x["match"] == v.match and x["kickoff"] < now for legs, in db.execute("SELECT legs FROM coupons") for x in json.loads(legs)):
        raise HTTPException(409, "Tego meczu nie ma na kuponach albo jego termin jeszcze nie minął.")
    if not v.void and v.match not in ako.load_void(db):
        raise HTTPException(409, "Ten mecz nie jest oznaczony jako nierozegrany.")
    with db:
        ako.set_result(db, v.match, ako.VOID if v.void else None)
    return dict(ok=True)


@app.post("/api/settle")
def settle(db: DB):
    with db:
        ako.settle(db)
    return dict(open=db.execute("SELECT COUNT(*) FROM coupons WHERE won IS NULL AND mode != 'symulator'").fetchone()[0])


job, job_lock = None, threading.Lock()


def job_state():
    log = CACHE / "collect.log"
    text = log.read_text("utf-8", "replace") if job and log.exists() else ""
    code = job.poll() if job else None
    failed = re.findall(r"^\[BLAD\] ([^:]+):", text, re.M)
    return dict(running=job is not None and code is None, done=len(re.findall(r"^\[(?:ok|BLAD)\]", text, re.M)), steps=STEPS,
                failed=failed or (["zbieranie"] if code else []))


@app.get("/api/zbiorka")
def collect_state():
    return job_state()


@app.post("/api/zbiorka")
def collect_start():
    """Osobny proces, ten sam co `python collect.py`. Najwyzej jeden naraz."""
    global job
    with job_lock:
        if not job or job.poll() is not None:
            CACHE.mkdir(parents=True, exist_ok=True)
            with open(CACHE / "collect.log", "wb") as log:
                job = subprocess.Popen(COLLECT, cwd=CACHE if FROZEN else ROOT, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return job_state()


class Automation(BaseModel):
    create: bool = False
    enabled: bool
    times: list[Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]] = Field(min_length=1, max_length=6)
    inspiracje: int = Field(ge=0, le=100)
    simulator: bool
    coupons: int = Field(ge=1, le=5)
    stake: Stake
    off: list[Literal[tuple(ako.STRATEGIES)]]


def schedule(*args):
    """Stan zadania w Harmonogramie zadan Windows, z argumentami takze jego zmiana."""
    if not WINDOWS:
        return dict(exists=False, enabled=False, running=False, times=[], next=None)
    if FROZEN:
        args = (*args, "-Exe", str(AUTOMAT))
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "harmonogram.ps1"), *args],
                           capture_output=True, text=True, errors="replace", timeout=60, stdin=subprocess.DEVNULL,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return json.loads(r.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise HTTPException(500, "Harmonogram zadań Windows nie odpowiedział. Ustawienia się nie zmieniły.")


def last_run():
    """Ostatnie uruchomienie z harmonogramu, z jego logu."""
    log = CACHE / "harmonogram.log"
    if not log.exists():
        return None
    first, _, text = log.read_text("utf-8", "replace").partition("\n")
    failed = re.findall(r"^\[BLAD\] ([^:]+):", text, re.M) + (["kupony z Inspiracji"] if "[STOP]" in text else [])
    return dict(at=first.replace(" ", "T"), finished=" symulator: " in text, failed=failed)


@app.get("/api/automation")
def automation(db: DB):
    return dict(schedule("-Show"), supported=WINDOWS, **load_settings(db), strategies=ako.STRATEGIES, last=last_run())


@app.put("/api/automation")
def set_automation(db: DB, a: Automation):
    if a.create or schedule("-Show")["exists"]:  # zapis symulatora nie zaklada usunietego zadania
        schedule("-Times", ",".join(sorted(set(a.times))), *([] if a.enabled else ["-Off"]))
    save_settings(db, a.model_dump())
    return dict(ok=True)


@app.delete("/api/automation")
def delete_automation():
    schedule("-Remove")
    return dict(ok=True)


Provider = Literal[tuple(ai.PROVIDERS)]


class Key(BaseModel):
    provider: Provider
    key: str = Field(max_length=500)  # pusty tylko dla lokalnego modelu
    url: str | None = Field(None, max_length=200)


class Active(BaseModel):
    provider: Provider
    model: str = Field(min_length=1, max_length=200)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=40000)


class Chat(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=40)
    screen: str = Field("", max_length=12000)  # zakladka, filtry i zolty kupon
    lang: Literal["pl", "en", "uk"] = "pl"


@app.exception_handler(ai.AiError)
def ai_error(request, e):
    return JSONResponse(dict(detail=translate(str(e), request)), 409)


@app.exception_handler(HTTPException)
def http_error(request, e):
    return JSONResponse(dict(detail=translate(e.detail, request) if isinstance(e.detail, str) else e.detail), e.status_code, e.headers)


@app.get("/api/ai")
def ai_state():
    return ai.public_state()


@app.put("/api/ai/key")
def ai_key(k: Key):
    ai.set_key(k.provider, k.key, k.url)
    return ai.public_state()


@app.delete("/api/ai/key/{provider}")
def ai_key_delete(provider: Provider):
    ai.delete_key(provider)
    return ai.public_state()


@app.get("/api/ai/models/{provider}")
def ai_models(provider: Provider):
    return ai.list_models(provider)


@app.put("/api/ai/active")
def ai_active(a: Active):
    ai.activate(a.provider, a.model)
    return ai.public_state()


@app.post("/api/chat")
def chat(db: DB, c: Chat):
    if c.messages[-1].role != "user":
        raise HTTPException(422, "Ostatnia wiadomość musi być Twoja.")
    return ai.chat(db, current(db) if last_ts(db) else [], [m.model_dump() for m in c.messages], c.screen,
                   (age(db) or 99) <= ako.MAX_AGE_H, c.lang)


@app.get("/api/changes")
def changes():
    """Dziennik zmian to sekcja „Zrobione” z BACKLOG.md."""
    done = (ROOT / "BACKLOG.md").read_text("utf-8").partition("## Zrobione")[2]
    out, version = [], None
    for v, d, t in re.findall(r"^(?:### (\d+\.\d+\.\d+)\b.*|- (\d{4}-\d\d-\d\d): (.+))$", done, re.M):
        version = v or version
        if d:
            out.append(dict(version=version, day=d, text=t.replace("`", "")))
    return out


if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True))


# --- komunikaty dla uzytkownika w jezyku strony (naglowek Accept-Language) ---
# Kluczem jest polski tekst; {} to wstawiona wartosc. Nowy komunikat dopisz tutaj, test pilnuje kompletnosci.
MESSAGES = {
    "Kupon musi mieć choć jeden typ.": ("A slip needs at least one pick.", "У купоні має бути хоча б один прогноз."),
    "Nie znaleziono przeglądarki Chrome ani Edge.": ("Chrome or Edge browser not found.", "Не знайдено браузера Chrome або Edge."),
    "Okno STS się nie otworzyło.": ("The STS window did not open.", "Вікно STS не відкрилося."),
    "Strona STS się nie załadowała. Spróbuj jeszcze raz.": ("The STS page did not load. Try again.", "Сторінка STS не завантажилася. Спробуйте ще раз."),
    "Nie udało się sterować oknem STS.": ("Could not control the STS window.", "Не вдалося керувати вікном STS."),
    "Część meczów z kuponu już się zaczęła albo ich nie znamy.": ("Some matches on the slip have already started or are unknown.", "Деякі матчі з купона вже почалися або невідомі."),
    "Nie udało się połączyć z STS.": ("Could not connect to STS.", "Не вдалося з'єднатися з STS."),
    "Tych typów nie ma teraz w ofercie STS: {}.": ("These picks are not in the STS offer right now: {}.", "Цих подій зараз немає в пропозиції STS: {}."),
    "Żądanie z obcej strony.": ("Request from a foreign page.", "Запит з чужої сторінки."),
    "Kursy są starsze niż 12 godzin albo ich brak. Kliknij „Odśwież dane”.": (
        "The odds are older than 12 hours or missing. Click “Refresh data”.", "Коефіцієнти старші за 12 годин або їх немає. Натисніть «Оновити дані»."),
    "Teraz niedostępne w STS: {}. Mecz się zaczął albo STS wstrzymał ten kurs. Usuń typ albo chwilę poczekaj.": (
        "Not available at STS now: {}. The match has started or STS suspended these odds. Remove the pick or wait a moment.",
        "Зараз недоступно в STS: {}. Матч почався або STS призупинив цей коефіцієнт. Видаліть подію або трохи зачекайте."),
    "Na kuponie może być tylko jeden typ z danego meczu.": ("A slip can have only one pick per match.", "На купоні може бути лише одна подія з матчу."),
    "Tego kuponu już nie ma.": ("This slip no longer exists.", "Цього купона вже немає."),
    "Ten mecz jeszcze się nie skończył.": ("This match has not finished yet.", "Цей матч ще не закінчився."),
    "Tego meczu nie ma na kuponach albo jego termin jeszcze nie minął.": (
        "This match is not on any slip or its date has not passed yet.", "Цього матчу немає на купонах або його час ще не минув."),
    "Ten mecz nie jest oznaczony jako nierozegrany.": ("This match is not marked as not played.", "Цей матч не позначено як нерозіграний."),
    "Harmonogram zadań Windows nie odpowiedział. Ustawienia się nie zmieniły.": (
        "Windows Task Scheduler did not respond. The settings did not change.", "Планувальник завдань Windows не відповів. Налаштування не змінилися."),
    "Ostatnia wiadomość musi być Twoja.": ("The last message must be yours.", "Останнє повідомлення має бути вашим."),
    "Windows nie odczytał zapisanego klucza. Wpisz go jeszcze raz.": ("Windows could not read the saved key. Enter it again.", "Windows не зміг прочитати збережений ключ. Введіть його ще раз."),
    "System nie udostępnił magazynu haseł. Na Linuksie zainstaluj i odblokuj GNOME Keyring albo KWallet.": (
        "The system did not provide a password store. On Linux install and unlock GNOME Keyring or KWallet.",
        "Система не надала сховища паролів. У Linux встановіть і розблокуйте GNOME Keyring або KWallet."),
    "Brak klucza API dla tego dostawcy.": ("No API key for this provider.", "Немає ключа API для цього постачальника."),
    "W magazynie haseł nie ma już tego klucza. Wpisz go jeszcze raz.": ("The password store no longer has this key. Enter it again.", "У сховищі паролів більше немає цього ключа. Введіть його ще раз."),
    "Podaj adres z tego komputera albo sieci domowej, np. http://localhost:11434 albo http://192.168.1.20:1234.": (
        "Enter an address on this computer or your home network, e.g. http://localhost:11434 or http://192.168.1.20:1234.",
        "Вкажіть адресу цього комп'ютера або домашньої мережі, напр. http://localhost:11434 або http://192.168.1.20:1234."),
    "Wklej klucz API.": ("Paste the API key.", "Вставте ключ API."),
    "Najpierw wpisz klucz API tego dostawcy.": ("First enter this provider's API key.", "Спершу введіть ключ API цього постачальника."),
    "Pod tym adresem nie ma serwera modeli. Sprawdź adres i port.": ("There is no model server at this address. Check the address and port.", "За цією адресою немає сервера моделей. Перевірте адресу й порт."),
    "Dostawca AI przysłał niezrozumiałą odpowiedź.": ("The AI provider sent an answer that could not be read.", "Постачальник ШІ надіслав незрозумілу відповідь."),
    "Połączenie działa, ale nie ma tam żadnego modelu. Najpierw pobierz model w tamtym programie.": (
        "The connection works, but there is no model there. Download a model in that program first.", "Підключення працює, але там немає жодної моделі. Спершу завантажте модель у тій програмі."),
    "Na tym koncie nie ma modelu, który obsłuży czat.": ("This account has no model that can handle the chat.", "На цьому обліковому записі немає моделі для чату."),
    "Model odmówił odpowiedzi na to pytanie. Zapytaj inaczej.": ("The model refused to answer this question. Ask differently.", "Модель відмовилася відповідати на це питання. Запитайте інакше."),
    "Dostawca AI przysłał pustą odpowiedź. Spróbuj ponownie albo wybierz inny model.": (
        "The AI provider sent an empty answer. Try again or choose another model.", "Постачальник ШІ надіслав порожню відповідь. Спробуйте ще раз або виберіть іншу модель."),
    "Ten model nie umie korzystać z danych programu. Wybierz w ustawieniach czatu model z obsługą narzędzi (tools).": (
        "This model cannot use the program's data. In chat settings choose a model that supports tools.",
        "Ця модель не вміє користуватися даними програми. У налаштуваннях чату виберіть модель із підтримкою інструментів (tools)."),
    "Najpierw połącz program z dostawcą AI.": ("First connect the program to an AI provider.", "Спершу підключіть програму до постачальника ШІ."),
    "Dostawca odrzucił klucz API. Sprawdź, czy jest cały i aktywny.": ("The provider rejected the API key. Check that it is complete and active.", "Постачальник відхилив ключ API. Перевірте, чи він повний і активний."),
    "Brak środków na koncie u dostawcy AI. Doładuj je na jego stronie.": ("No funds on the AI provider account. Top it up on their website.", "На рахунку постачальника ШІ немає коштів. Поповніть його на сайті."),
    "Dostawca nie zna tego modelu. Wybierz inny.": ("The provider does not know this model. Choose another.", "Постачальник не знає цієї моделі. Виберіть іншу."),
    "Dostawca AI odmówił: za dużo zapytań albo skończyły się środki na koncie. Spróbuj później lub sprawdź konto.": (
        "The AI provider refused: too many requests or the account ran out of funds. Try later or check the account.",
        "Постачальник ШІ відмовив: забагато запитів або закінчилися кошти. Спробуйте пізніше або перевірте рахунок."),
    "Serwer dostawcy AI ma teraz kłopot. Spróbuj za chwilę.": ("The AI provider's server has a problem right now. Try again shortly.", "Сервер постачальника ШІ зараз має проблему. Спробуйте за хвилину."),
    "Dostawca AI odrzucił zapytanie (błąd {}). Spróbuj innego modelu.": ("The AI provider rejected the request (error {}). Try another model.", "Постачальник ШІ відхилив запит (помилка {}). Спробуйте іншу модель."),
    ai.TIMEOUT: ("The AI provider did not answer in time. Try again or choose a faster model.", "Постачальник ШІ не відповів вчасно. Спробуйте ще раз або виберіть швидшу модель."),
    ai.OFFLINE: ("Could not connect to the AI provider. Check the internet and the key.", "Не вдалося з'єднатися з постачальником ШІ. Перевірте інтернет і ключ."),
    ai.LOCAL_OFFLINE: ("The local model program is not responding. Start it, turn on its server and check the address.",
                       "Програма з локальною моделлю не відповідає. Запустіть її, увімкніть у ній сервер і перевірте адресу."),
    ai.LOCAL_CRASH: ("The local model program could not start the model (error {}). Try a smaller model; if that does not help, update that program and the graphics driver.",
                     "Програма з локальною моделлю не змогла її запустити (помилка {}). Спробуйте меншу модель, а якщо не допоможе, оновіть цю програму й драйвер відеокарти."),
    ai.LOCAL_ERROR: ("The local model rejected the request (error {}). Choose a model that supports tools and set the context in its program to at least 16 thousand tokens.",
                     "Локальна модель відхилила запит (помилка {}). Виберіть модель із підтримкою інструментів (tools) і встановіть у її програмі контекст щонайменше 16 тисяч токенів."),
}
_PATTERNS = [(re.compile(re.escape(pl).replace(r"\{\}", "(.*?)") + "$", re.S), tr) for pl, tr in MESSAGES.items()]


def translate(text, request):
    """Polski komunikat w jezyku przegladarki; nieznany tekst zostaje po polsku."""
    lang = (request.headers.get("accept-language") or "pl")[:2].lower()
    if lang not in ("en", "uk"):
        return text
    for pattern, tr in _PATTERNS:
        if m := pattern.match(text):
            return tr[lang == "uk"].format(*m.groups())
    return text


def main():
    import uvicorn
    if not DIST.exists():
        sys.exit("Brak zbudowanej strony (web/dist). Pobierz gotowa paczke albo zbuduj strone wedlug README.md.")
    with socket.socket() as s:
        running = s.connect_ex((HOST, PORT)) == 0
    if running:  # drugie uruchomienie tylko pokazuje dzialajacy program
        webbrowser.open(f"http://{HOST}:{PORT}")
        sys.exit()
    print(f"AkuBetLab dziala: http://{HOST}:{PORT}\nZamkniecie tego okna wylacza program.", flush=True)
    if not os.environ.get("AKUBETLAB_BEZ_PRZEGLADARKI"):
        threading.Timer(1.5, webbrowser.open, [f"http://{HOST}:{PORT}"]).start()
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")


if __name__ == "__main__":
    main()

