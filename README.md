# AkuBetLab

Narzędzie do analizy meczów i układania kuponów AKO, działające na Twoim komputerze. Samo nie stawia zakładów i nie daje przewagi nad bukmacherem.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-moderato-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/moderato)

**Wersja rozwojowa, bez podpisu cyfrowego.** Instalacja na Windows, Macu i Linuksie: [INSTALACJA.md](INSTALACJA.md).
Program jest niezależny, niezwiązany ze STS. Zakłady są dla pełnoletnich i mogą uzależniać.

Założenia i wyniki: [PLAN.md](PLAN.md), kolejka prac: [BACKLOG.md](BACKLOG.md),
opis dla LLM: [CLAUDE.md](CLAUDE.md).

Uruchamianie z kodu na Windows: dwuklik na `AkuBetLab.bat`. Sam tworzy środowisko w `%LOCALAPPDATA%\akubetlab\venv`, instaluje biblioteki i otwiera stronę.
Godziny pobierania ustawia się w zakładce Automaty, a klucz do AI w oknie Czat AI (przycisk w prawym dolnym rogu). Reszta to komendy dla programisty:

```powershell
pip install -r requirements-dev.txt
python collect.py                    # zbiera dane (kilka minut)
python collect.py status             # co jest w bazie
powershell -NoProfile -ExecutionPolicy Bypass -File harmonogram.ps1   # włącza harmonogram, codziennie o 10:00; godziny i resztę zmienisz w zakładce Automaty
python ako.py --stawka 2             # kupony z typów, na które zgadzają się źródła (--symuluj, --rozlicz)
python inspiracje.py pobierz              # do 60 nowych kuponów z Inspiracji STS (ok. 3 min)
python inspiracje.py                      # które typy powtarzają się w kuponach z kursem 100+
python api.py                         # front w przeglądarce: kursy, AKO, Inspiracje, kupony
python backtest.py                   # backtest na sezonach 2019-2025 (ok. minuty)
python -m pytest -q                  # testy
python -m PyInstaller akubetlab.spec   # gotowa paczka w dist/; potem: python sprawdz_paczke.py "dist/AkuBetLab/AkuBetLab.exe"
git config core.hooksPath .githooks  # po sklonowaniu: blokada commitowania kluczy
```

Baza SQLite: `data/akubetlab.db` (inny folder: zmienna `AKUBETLAB_DATA`). OneDrive kopiuje ją na inne komputery, git ją ignoruje.
Nie uruchamiaj programu na dwóch komputerach naraz i poczekaj, aż OneDrive skończy synchronizację, bo powstaną dwie wersje bazy.
Pobrane archiwa do backtestu: `%LOCALAPPDATA%\akubetlab`.
Wymaga Pythona 3.11+.

Front działa tylko na tym komputerze (`http://127.0.0.1:8765`). Po zmianie w `web/src` zbuduj go ponownie (Node 20.19+):
`powershell -ExecutionPolicy Bypass -File web/build.ps1`. Gotowy `web/dist` kopiuje OneDrive, więc na laptopie Node nie jest potrzebny.
Klucze API wpisuje się w oknie Czat AI; szyfruje je Windows (DPAPI) w `%LOCALAPPDATA%\akubetlab\ai.json`, a na Macu i Linuksie trzyma je systemowy magazyn haseł. Nigdy w plikach repo.
Paczki na trzy systemy buduje `.github/workflows/paczki.yml` po wypchnięciu znacznika `v*`; wydanie powstaje jako szkic.

## Wsparcie

Jeśli program Ci się przydaje, możesz wesprzeć jego rozwój, stawiając mi kawę: [buymeacoffee.com/moderato](https://buymeacoffee.com/moderato).
Dzięki temu mogę poświęcić więcej czasu na nowe funkcje i poprawki. Dziękuję! ☕

Licencja: [MIT](LICENSE).
