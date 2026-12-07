"""Okno STS: osobny Chrome (albo Edge) z wlasnym profilem, w ktorym program wpisuje kupon.

Program wlacza przegladarke z portem DevTools tylko na 127.0.0.1, otwiera sts.pl i wpisuje typy do kuponu STS
(localStorage "betslip-cache", ksztalt jak w collect.sts_events). Zaklad stawia zawsze uzytkownik.
Profil lezy w CACHE/sts-okno, wiec logowanie do STS zostaje miedzy kuponami.
ponytail: jedna przegladarka, port na sztywno; drugi port, gdyby ktos mial juz cos na 9333.
Port DevTools slucha tylko lokalnie; strony z internetu nie moga z niego korzystac (Chrome wymaga --remote-allow-origins),
a program dziala na prawach uzytkownika, ktory i tak ma dostep do plikow profilu. Bezpieczniejszy bylby --remote-debugging-pipe,
ale wtedy okno ginie razem z serwerem.
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from websockets.sync.client import connect

from collect import CACHE

PORT = 9333
PROFILE = CACHE / "sts-okno"
STS = "https://www.sts.pl/"
HOSTS = ("www.sts.pl", "sts.pl")

# wpisuje kupon na stronie STS; ten sam ksztalt, ktory STS zapisuje sam po kliknieciu kursow
FILL = """(d => {
  const c = JSON.parse(localStorage.getItem("betslip-cache") || "null")
  if (!c || !c.context) return false
  const x = c.context, ids = d.events.map(e => e.id)
  x.betslipEventEntityMap = Object.fromEntries(d.events.map(e => [e.id, e]))
  x.betslipEventIds = ids; x.betslipEvents = d.events; x.betslipStatus = "IN_PROGRESS"
  x.betslipTicketSystemType = ids.length > 1 ? "ako" : "solo"; x.stake = d.stake
  localStorage.setItem("betslip-cache", JSON.stringify(c))
  location.reload()
  return true
})"""


def default_browser():
    """Domyslna przegladarka Windows, jesli da sie nia sterowac (Chrome, Edge, Brave i inne na Chromium)."""
    try:
        import winreg
        key = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice"
        prog = winreg.QueryValueEx(winreg.OpenKey(winreg.HKEY_CURRENT_USER, key), "ProgId")[0]
        cmd = winreg.QueryValue(winreg.HKEY_CLASSES_ROOT, prog + r"\shell\open\command")
    except (ImportError, OSError):
        return None
    exe = cmd.split('"')[1] if cmd.startswith('"') else cmd.split()[0]
    return exe if Path(exe).name.lower() in ("chrome.exe", "msedge.exe", "brave.exe", "vivaldi.exe", "opera.exe") and Path(exe).is_file() else None


def browser():
    """Domyslna przegladarka, gdy jest na Chromium; inaczej Chrome, Brave albo Edge."""
    if exe := default_browser():
        return exe
    names = {"win32": [r"%ProgramFiles%\Google\Chrome\Application\chrome.exe", r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
                       r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe",
                       r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe", r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe", r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
                       r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"],
             "darwin": ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
                        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]}.get(sys.platform, [])
    for p in names:
        if Path(os.path.expandvars(p)).is_file():
            return os.path.expandvars(p)
    for p in ("google-chrome", "chromium", "chromium-browser", "brave-browser", "microsoft-edge"):
        if shutil.which(p):
            return shutil.which(p)
    raise RuntimeError("Nie znaleziono przeglądarki Chrome ani Edge.")


def devtools(path, method="GET"):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=method)
    with urllib.request.urlopen(req, timeout=2) as r:
        return json.load(r)


def sts_page():
    """Karta STS w oknie programu; wlacza okno, gdy go nie ma."""
    try:
        pages = devtools("/json/list")
    except OSError:
        exe = browser()
        profile = PROFILE / Path(exe).stem  # osobny profil na przegladarke: Brave nie czyta profilu Chrome
        profile.mkdir(parents=True, exist_ok=True)
        subprocess.Popen([exe, f"--remote-debugging-port={PORT}", "--remote-debugging-address=127.0.0.1",
                          f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", STS])
        for _ in range(40):
            time.sleep(0.5)
            try:
                pages = devtools("/json/list")
                break
            except OSError:
                pass
        else:
            raise RuntimeError("Okno STS się nie otworzyło.")
    page = next((p for p in pages if p.get("type") == "page" and urlsplit(p.get("url", "")).hostname in HOSTS), None)
    return page or devtools("/json/new?" + STS, "PUT")


class Tab:
    def __init__(self, page):
        if not str(page.get("webSocketDebuggerUrl", "")).startswith(f"ws://127.0.0.1:{PORT}/"):
            raise RuntimeError("Okno STS się nie otworzyło.")
        self.ws, self.n = connect(page["webSocketDebuggerUrl"], max_size=None, open_timeout=5), 0

    def call(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            r = json.loads(self.ws.recv(timeout=10))
            if r.get("id") == self.n:
                return r.get("result", {})

    def js(self, code):
        return self.call("Runtime.evaluate", expression=code, returnByValue=True).get("result", {}).get("value")


def fill(events, stake):
    """Otwiera STS w oknie programu i wpisuje kupon. Zwraca dopiero, gdy STS przyjal dane."""
    tab = Tab(sts_page())
    try:
        tab.call("Page.bringToFront")
        if tab.js("location.hostname") not in HOSTS:
            tab.call("Page.navigate", url=STS)
        for _ in range(60):  # strona STS sama zaklada pusty kupon po zaladowaniu
            if tab.js("document.readyState === 'complete' && !!localStorage.getItem('betslip-cache')") and tab.js("location.hostname") in HOSTS:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("Strona STS się nie załadowała. Spróbuj jeszcze raz.")
        if not tab.js(f"{FILL}({json.dumps(dict(events=events, stake=stake))})"):
            raise RuntimeError("Strona STS się nie załadowała. Spróbuj jeszcze raz.")
    finally:
        tab.ws.close()
