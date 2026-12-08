# AkuBetLab

[English](#english) · [Polski](#polski)

## English

A companion app for [STS](https://www.sts.pl), the Polish licensed bookmaker: it analyses football matches and builds AKO (accumulator) slips to play at STS, and it runs on your own computer. It never places bets by itself and gives no edge over the bookmaker, but it fills in the online slip on the STS website for you: you only have to confirm it.

**The name:** *Aku* is short for *akumulator* (AKO), the Polish word for an accumulator bet; *Bet* is the wager; *Lab* is the workshop where picks are tested before you play them.

AkuBetLab is a private hobby project, not a service or advice. It is a just-for-fun helper for building accumulator slips at STS (only there for now): it reads the STS offer and odds, compares them with other sources and shows how different ways of playing would turn out. It:

- works out the chance of each pick from odds without the bookmaker's margin,
- checks whether other sources (ProSoccer, player slips from STS Inspirations, average market odds, Zulubet) agree or object,
- builds accumulator suggestions and shows their chance and average return after tax,
- fills the chosen slip in STS with current STS odds and your stake ("Play online"); you click "Place bet" yourself,
- remembers your slips and settles them itself, with separate online and offline balances; a slip can be corrected if something differed in STS,
- lets you play "on paper" (offline) without spending money,
- compares strategies in the simulator and shows how accurate the sources are in Statistics,
- has an AI chat connected to language models from many companies: Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Mistral, OpenRouter (many models with one key) or a local model on your computer (Ollama, LM Studio); you add your own key, and the chat reads your data (odds, picks, your slips and balance, statistics) to analyse it and help you decide, e.g. which picks to drop or how a strategy has done so far; it can also filter tabs and put picks on the slip for you, but it never plays online or deletes anything,
- speaks English, Polish and Ukrainian and runs on Windows, Mac and Linux.

![Odds tab: picks with chance, price and the yellow slip](screenshots/odds.png)

![Played tab: your slips with state and balance](screenshots/played.png)

The bookmaker builds in a margin and winnings are taxed, so in the long run the average player loses. Past results do not predict the future.

**Play responsibly.** Do not use the program to make money from gambling or to chase losses. Gambling is for adults only (18+) and is addictive. Only stake what you can afford to lose and set a limit in advance. If playing stops being fun, stop and ask for help. Polish helpline for behavioural addictions: 801 889 880, daily 17:00–22:00.

Download: [Releases](../../releases) (packages are not digitally signed, see [INSTALACJA.md](INSTALACJA.md)). Licence: MIT. The program is independent and not affiliated with STS.

## Polski

Pomocnik do gry w [STS](https://www.sts.pl), polskim legalnym bukmacherze: analizuje mecze piłkarskie i układa kupony AKO do zagrania w STS, a działa na Twoim komputerze. Sam nie stawia zakładów i nie daje przewagi nad bukmacherem, ale wypełni za Ciebie kupon online na stronie STS: Ty musisz go tylko zatwierdzić.

**Skąd nazwa:** *Aku* to akumulator, czyli kupon AKO; *Bet* to zakład; *Lab* to pracownia, w której typy są sprawdzane, zanim je zagrasz.

AkuBetLab to prywatny projekt hobbystyczny, a nie usługa ani porada. Pomaga dla zabawy typować kupony AKO w STS (na razie tylko tam): czyta ofertę i kursy STS, porównuje je z innymi źródłami i pokazuje, jak wyszłyby różne sposoby gry. Program:

- liczy szansę każdego typu z kursów bez marży bukmachera,
- sprawdza, czy inne źródła (ProSoccer, kupony graczy z Inspiracji STS, średnie kursy rynku, Zulubet) się zgadzają albo sprzeciwiają,
- składa propozycje AKO i pokazuje ich szansę oraz średni zwrot po podatku,
- wpisuje wybrany kupon do STS z aktualnymi kursami STS i stawką („Zagraj online”); „Postaw” klikasz sam,
- pamięta Twoje kupony i sam je rozlicza, z osobnym bilansem online i offline; kupon można poprawić, gdy w STS coś wyszło inaczej,
- pozwala grać „na sucho” (offline), bez wydawania pieniędzy,
- porównuje strategie w symulatorze i pokazuje trafność źródeł w Statystykach,
- ma czat AI połączony z modelami językowymi wielu firm: Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Mistral, OpenRouter (wiele modeli na jeden klucz) albo lokalny model na Twoim komputerze (Ollama, LM Studio); dodajesz własny klucz, a czat czyta Twoje dane (kursy, typy, Twoje kupony i bilans, statystyki), analizuje je i pomaga w decyzjach, np. który typ odrzucić albo jak dotąd wypadła strategia; potrafi też ustawić filtry i dodać typy do kuponu, ale nigdy nie gra online i niczego nie kasuje,
- działa po polsku, angielsku i ukraińsku, na Windows, Macu i Linuksie.

![Zakładka Kursy: typy z szansą, ceną i żółtym kuponem](screenshots/odds.png)

![Zakładka Zagrane: Twoje kupony ze stanem i bilansem](screenshots/played.png)

Bukmacher wlicza marżę, a od wygranej jest podatek, więc na dłuższą metę przeciętny gracz traci. Wyniki z przeszłości nie przewidują przyszłości.

**Graj odpowiedzialnie.** Nie używaj programu do zarabiania na hazardzie ani do odrabiania strat. Hazard jest tylko dla pełnoletnich (18+) i uzależnia. Stawiaj tylko kwoty, których utrata Ci nie zaszkodzi, i ustal limit z góry. Jeśli gra przestaje być zabawą, przerwij ją i poproś o pomoc. Telefon zaufania dla osób uzależnionych behawioralnie i ich bliskich: 801 889 880, codziennie 17:00–22:00.

Pobieranie: [Releases](../../releases) (paczki bez podpisu cyfrowego, zobacz [INSTALACJA.md](INSTALACJA.md)). Licencja: MIT. Program jest niezależny i niezwiązany ze STS.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-moderato-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/moderato)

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
