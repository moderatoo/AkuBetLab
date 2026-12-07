# AkuBetLab (repo `akubetlab`): instrukcja dla LLM

Prywatne narzędzie CLI w Pythonie: zbiera kursy STS i statystyki, wyłapuje ciekawe kursy i składa kupony AKO
za 2–5 zł z typów, które są prawdopodobne i uzasadnione. Kurs łączny jest wynikiem, nie celem. Rozmowa, dokumentacja i komunikaty są po polsku (w kodzie bez polskich znaków,
poza nazwami rynków STS).

## Gdzie co jest

| Plik | Rola |
|---|---|
| `collect.py` | zbieranie do SQLite, schemat bazy (`SCHEMA`), ligi (`LEAGUES`), rynki (`MARKETS`), łączenie nazw drużyn |
| `ako.py` | szanse, ranking kursów, składanie AKO, kupony na papierze i ich rozliczanie |
| `inspiracje.py` | kupony z Inspiracji STS (dawniej Strefa): pobieranie i najczęstsze typy |
| `stats.py` | zakładka Statystyki: kupony, trafność typów i źródeł (zawsze na tych samych meczach co kursy) |
| `stsokno.py` | okno STS: osobna przeglądarka, w której program wpisuje kupon (`POST /api/sts`) |
| `ai.py` | czat AI: dostawcy (Claude przez SDK, OpenAI przez Responses API, reszta przez chat/completions), klucze, narzędzia |
| `AkuBetLab.bat` | uruchamianie bez konsoli: venv w `%LOCALAPPDATA%\akubetlab\venv`, biblioteki, serwer |
| `api.py` | FastAPI: lokalne API i serwowanie `web/dist` |
| `web/` | front: React, Vite, Tailwind 4, shadcn/ui (Radix); kolory w `src/index.css`, typy i formaty w `src/lib/api.ts` |
| `harmonogram.ps1` | zadanie Windows „akubetlab”: `collect.py codziennie` (Inspiracje, potem zwykła zbiórka) o ustawionych godzinach, log `%LOCALAPPDATA%\akubetlab\harmonogram.log` |
| `backtest.py` | backtest (numpy, tylko do badań); program liczy marżę i podatki w `ako.fair` i `ako.payout`, bez ciężkich bibliotek |
| `prosoccer_history.py` | jednorazowa ocena ProSoccer na kopiach z Wayback |
| `start.py`, `akubetlab.spec`, `sprawdz_paczke.py`, `.github/workflows/paczki.yml` | gotowe paczki na Windows, Maca i Linuksa; `requirements.txt` to tylko program, reszta w `requirements-dev.txt` |
| `INSTALACJA.md` | instrukcja dla użytkownika na każdy system, z ostrzeżeniami o braku podpisu |
| `PLAN.md` | decyzje, źródła, wyniki badań |
| `BACKLOG.md` | co dalej i w jakiej kolejności |

Baza: SQLite w `data/akubetlab.db` (w katalogu projektu, więc kopiuje ją OneDrive; git ją ignoruje). Tabele: `matches`, `odds` (1X2 i 2,5 gola wg źródła),
`sts_odds` (wszystkie rynki STS), `prosoccer`, `forecasts` (Zulubet, Statarea), `sts_popular`, `sts_tipsters`, `coupons` (nasze), `inspiracje_coupons`, `inspiracje_legs`. Testy: `python -m pytest -q`. Komendy dla użytkownika: `README.md`.

## Zasady, których nie wolno złamać

- Klucze i hasła nigdy nie trafiają do repo, bazy ani OneDrive. Klucze AI wpisuje użytkownik w Czacie; leżą zaszyfrowane (DPAPI) w `%LOCALAPPDATA%\akubetlab\ai.json` i API nigdy ich nie oddaje. Hook `.githooks/pre-commit` to sprawdza.
- Lokalny model (`local` w `ai.py`) łączy się tylko z localhostem i prywatnymi adresami IP (`ai.local_url`). Nie rozszerzać tego na nazwy domen.
- AI czyta bazę tylko do odczytu. Zmienia stronę wyłącznie przez listę `actions` (widok, żółty kupon, kupon offline, odświeżenie, rozliczenie), którą wykonuje `act` w `App.tsx`.
  Nigdy: kupon online, kasowanie, automaty, klucze. Filtry zakładek trzyma `web/src/lib/view.ts`; nowe pole dopisać też do `VIEWS` w `ai.py`. Jej odpowiedzi renderujemy jako tekst, bez HTML, linków i obrazków.
- Użytkownik nie programuje: wszystko, co ma zrobić, musi dać się zrobić w przeglądarce albo dwuklikiem.
- Program nigdy nie stawia zakładu. Może przygotować koszyk, kliknięcie należy do użytkownika.
- Bonusy i promocje STS (Game Changer, SuperOferta itd.) są poza zakresem.
- Sezon 2025/26 był testem końcowym i jest zużyty. Nie stroić na nim niczego.
- Nie obiecywać przewagi. Pokazywać szansę i średni zwrot po podatku.
- Inspiracje: jeden kupon na 3 sekundy, bez powtórek, limit na uruchomienie, stop przy pierwszej odmowie. Nie omijać blokad STS.
  Danych graczy nie zapisywać.

## Jak działa wycena

- Szansa pochodzi ze średniego kursu rynkowego bez marży, gdy rynek wycenia dany typ (1X2, podwójna szansa, 2,5 gola).
  W pozostałych przypadkach z kursów STS bez marży; taki typ nigdy nie pokaże ceny powyżej uczciwej.
- Nie składać AKO pod zadany kurs ani po najniższej marży: użytkownik to odrzucił.
- Typ wchodzi na listę, gdy ma szansę od 60%, kurs od 1,30, co najmniej 2 głosy źródeł za i żadnego przeciw (`ako.opinions`, `ako.ranking`).
  Z początku listy powstają: rozsądny (8), odważny (12), tasiemiec (do 30).
- Zulubet ma tylko głos przeciw: rynek „Mecz”, szansa z kursów od 60%, a on daje poniżej 50%. Statarea jest zbierana bez głosu, do oceny.
  Obie są w `forecasts` (ostatnia prognoza sprzed meczu). Nowe źródło dostaje głos dopiero po sprawdzeniu na wynikach.
- Mecze piłkarskie z kuponów z Inspiracji dochodzą do `matches` także spoza `LEAGUES` (liga to wtedy „kraj, rozgrywki”), bez limitu 4 dni.
  ProSoccer łączy się z nimi po samych nazwach i godzinie, z ostrzejszym progiem. Wyniki dokłada Statarea (`collect_scores`, tabela `results`): puchary tylko z naszych kuponów i gdy przebieg meczu nie wychodzi poza 90 minut.
  Brakujący wynik użytkownik wpisuje ręcznie (`results`). Mecz, który się nie odbył, oznacza sam (`ako.VOID`, kurs 1,00); każda taka zmiana idzie przez `ako.set_result`, które liczy kupony od nowa.
- Szansa liczona jest zawsze z kursów. Głosy źródeł decydują o wyborze, ale jej nie podnoszą: na historii ProSoccer nic nie dodawał.
  Symulator (`ako.simulate`, tryb `symulator` w `coupons`) gra też wersje „bez zrodel”, żeby to sprawdzić: domyślnie raz dziennie na strategię,
  tylko mecze z najbliższej doby, żaden mecz dwa razy w strategii. Reguł strategii nie zmieniać po cichu, bo psuje to porównanie.
- Nowy rynek: dopisać do `MARKETS` i obsłużyć w `ako.hit` (test pilnuje zgodności obu miejsc).

## Kanał danych STS

Połączenia otwierać z `ping_interval=None`, bo serwer zrywa je po standardowym pingu.
`wss://www.sts.pl/sbk/api/sbk`, bez logowania. Wysyłamy `{"t":1,"u":[{"s":"f_<id meczu>_pl","n":0}]}`; odpowiedź to linia
nagłówka i linia JSON z pełnym stanem (`f:1`), potem same zmiany. `B.S.1.m` to nazwy rynków, `P` to produkty:
zwykłe kursy mają klucz `1m...`, `16m...` to SuperOferta.

Kursy z kuponu sprawdza `collect.refresh_odds` (`POST /api/odds`): tylko mecze z kuponu, co 30 s przy widocznej stronie, nie częściej niż co 20 s na mecz, stop po awarii.
Nadpisuje kursy ostatniej zbiórki, a godzinę trzyma `sts_checked`; `Leg.ts` mówi, z kiedy jest kurs.
Historia kursu to kolejne zbiórki w `sts_odds` (`ako.history`), a `Leg.first` to pierwszy zapisany kurs. Zmiana kursu jest tylko do wglądu: nie ma głosu przy wyborze typów.

Kupon na stronie STS: `collect.sts_events` buduje wpisy z kanału (id typu `<produkt>_<rynek>_<linia>_<typ>`), a `stsokno.py`
otwiera osobny Chrome/Edge (profil `CACHE/sts-okno`, DevTools tylko na 127.0.0.1:9333) i wpisuje je do `localStorage["betslip-cache"]`
(`betslipEventEntityMap`, `betslipEventIds`, `betslipEvents`). Format podpatrzony; gdy STS go zmieni, poprawić te dwa miejsca.
Program nigdy nie klika „Postaw”, nie loguje się do STS i nie akceptuje za użytkownika zgód na stronie.

Paczka (`collect.FROZEN`) trzyma bazę w folderze użytkownika (`CACHE/data`), a nie obok kodu. Automat jest tylko na Windows; na Macu i Linuksie „Odśwież dane” pobiera też Strefę.

## Front

- Nigdy nie uruchamiać `npm install` w `web/`: katalog jest w OneDrive. `web/build.ps1` kopiuje źródła do `%LOCALAPPDATA%\akubetlab\web`,
  tam buduje i oddaje sam `web/dist`. Nowe pakiety i komponenty shadcn dodawać w tej kopii, potem skopiować
  `package.json`, `package-lock.json` i pliki z `src/components/ui`.
- Wszystkie obliczenia (szansa, podatek, kurs łączny) robi Python. Front wysyła tylko mecz, rynek, typ i stawkę.
- „Odśwież dane” uruchamia `collect.py` jako osobny proces (log: `%LOCALAPPDATA%\akubetlab\collect.log`). Zbieranie najpierw pobiera, potem zapisuje:
  transakcja otwarta podczas czekania na sieć blokuje zapis kuponów. Nowy krok w `collect()` to także `STEPS` w `api.py`.
- Serwer słucha wyłącznie na 127.0.0.1, sprawdza nagłówek Host i odrzuca zmiany z obcym Origin. Nie wystawiać go do sieci.
- Zakładka Automaty: godziny i włącznik zna tylko Harmonogram zadań Windows (API woła `harmonogram.ps1`), reszta jest w tabeli `settings` (`collect.SETTINGS`).
- Zakładka Pomoc (`Help.tsx`) opisuje źródła, progi i zasady: po ich zmianie poprawić tekst. Dziennik zmian czyta „Zrobione” z `BACKLOG.md`.
- Kupon ma tryb: online (użytkownik stawia go sam w STS) albo offline (na papierze). Oba są w historii i rozliczane, z osobnym bilansem.
  Propozycja po usunięciu typu zapisuje się jako `wlasny`, żeby nie psuć porównania strategii.
- Kolor oznacza rodzaj rynku (`--m-*`), żółty oznacza kupon. Motyw jasny i ciemny zmieniać razem.
- Języki: polski, angielski, ukraiński (i18next, `web/src/lib/i18n.ts`). Każdy tekst strony idzie przez `t()` i trafia do wszystkich trzech plików
  `web/src/locales/*.json` (Pomoc też tam jest); `test_locales.py` pilnuje kompletu. Liczby, kwoty i daty tylko przez funkcje z `lib/api.ts`
  (Intl według języka), nigdy `toLocaleString("pl-PL")`. Nazwy rynków, typów i strategii są identyfikatorami po polsku: tłumaczy je tylko ekran
  (`marketName`, `pickName`, `styleName`). Komunikat błędu z Pythona dopisać do `api.MESSAGES`. Dziennik zmian zostaje po polsku. Font Fira Sans ma cyrylicę.

## Wersje

Numer `X.Y.Z` to pierwszy nagłówek `### X.Y.Z` w „Zrobione” (`BACKLOG.md`); czyta go `api.VERSION`, a paczki pilnują, żeby znacznik `vX.Y.Z` był taki sam.
Podbijać przy wydaniu paczki, nie przy każdym commicie. Z: same poprawki. Y: nowa funkcja. X: zmiana, po której użytkownik musi coś zrobić (np. stara baza nie pasuje).
Zaczynamy od 0.1.0; 1.0.0 to pierwsza wersja uznana za stabilną. Po wydaniu następny wpis dziennika dostaje nowy nagłówek nad poprzednim.

## Praca z repo

- Najprostsze działające rozwiązanie, mało plików, bez abstrakcji na zapas. Nietrywialna logika ma mały test.
- Mały commit na temat, opis po polsku. Po zmianie zachowania zaktualizować README, PLAN albo BACKLOG.
