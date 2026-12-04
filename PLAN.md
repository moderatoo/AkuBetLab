# AkuBetLab: plan

Lokalne narzędzie w Pythonie: zbiera dane, liczy prawdopodobieństwa, filtruje mecze przez Claude
i układa kupony AKO za 2–5 zł. Przygotowuje koszyk w STS, a zakład zawsze stawia użytkownik.

## Decyzje

- Lekki projekt od zera, bez forka. Kod z repozytoriów bez licencji wolno zapożyczać, bo projekt
  jest prywatny. **Przed publikacją trzeba go usunąć.**
- Start: Premier League, LaLiga, Bundesliga, Serie A, Ligue 1, Ekstraklasa.
  Rynki: 1X2 i powyżej/poniżej 2,5 gola (Ekstraklasa ma w archiwum tylko 1X2).
- Szanse bierzemy z rynku bez marży (po backteście; wcześniej: model zmieszany z rynkiem). Claude nie widzi kursów; tylko odrzuca mecze
  (kontuzje, rotacje, motywacja), a każdy fakt musi mieć źródło i datę.
- Claude przez API, domyślnie `claude-opus-5-5`. Porównanie z tańszym modelem w etapie 3.
- Program daje 3 propozycje (rozsądny, odważny, tasiemiec): stawka, możliwa wygrana, szansa, średni wynik po podatku.
- Kupony na papierze w bazie oraz prawdziwe po 2 zł. Roboczy limit: 40 zł miesięcznie,
  bez podnoszenia stawek po przegranej.
- Cel (zmieniony 3.12.2026): AKO sensowne i możliwie prawdopodobne, z typów popartych statystykami, prognozami, Strefą i LLM.
  Kurs łączny jest wynikiem. Trzy długości: rozsądny (ok. 8 zdarzeń), odważny (ok. 12), tasiemiec (wszystkie zgodne typy).
  Bonusy i promocje STS nas nie interesują.
- Koszyk: użytkownik loguje się sam w osobnym profilu przeglądarki, program wpisuje zdarzenia
  i stawkę, po czym się zatrzymuje. Gdy kurs spadł, przerywa.
- Sekrety tylko w zmiennych środowiskowych. Baza w `data/` (OneDrive, poza gitem), profil przeglądarki w `%LOCALAPPDATA%\akubetlab`,
  poza repo i OneDrive.

## Źródła

| Źródło | Rola | Uwagi |
|---|---|---|
| STS, kanał danych | kurs do gry | websocket bez logowania, wszystkie rynki meczu; opis w CLAUDE.md |
| STS, Strefa Inspiracji | kandydaci, popularność | skuteczność gracza to nie zysk |
| ProSoccer.gr | sygnał z wagą z historii | bywa zbyt pewny siebie; archiwum nie działa, są kopie w Wayback |
| football-data.co.uk | punkt odniesienia, backtest | historia i nadchodzące kursy |
| Understat | xG | parser do sprawdzenia |
| API-Football | kontuzje, składy | 100 zapytań dziennie; dostęp do bieżącego sezonu do sprawdzenia |

## Etapy

- [x] **0. Zbieranie:** ProSoccer, STS i rynek do SQLite (`collect.py`, uruchamiane ręcznie).
- [x] **1. Backtest:** `backtest.py`; wynik: nie ma przewagi (niżej).
- [ ] **2. Generator AKO:** `ako.py` składa AKO z 19 lig i 8 rynków według zgody źródeł,
  zapisuje i rozlicza na papierze. Zostało: kontrola na piątkowych kursach.
- [ ] **3. Claude:** rozmowa, filtr newsów, uzasadnienia.
- [ ] **4. Strefa Inspiracji:** ranking graczy według zysku, rozliczanie typów.
- [ ] **5. Koszyk STS:** wypełnianie kuponu przez Playwright.
- [ ] **6. Symulator, historia, front:** szczegóły i kolejność w [BACKLOG.md](BACKLOG.md).

MVP to etapy 0–3.

## Backtest

1. Model uczy się tylko na meczach sprzed danej kolejki. Ostatni pełny sezon to jeden test końcowy.
2. Najpierw pojedyncze zdarzenia: log-loss, Brier, kalibracja, porównanie z rynkiem bez marży.
3. Potem symulacja AKO z podatkiem 12%, porównana z losowym wyborem i samymi faworytami.
   Wynik: ROI z przedziałem niepewności i najdłuższa seria strat.
4. ProSoccer osobno, na kopiach z Wayback (wyrywkowe, wynik orientacyjny).
5. Claude i Strefa tylko na bieżąco: każdy kupon zapisany z filtrem i bez.

Próg: `iloczyn(szansa × kurs) × 0,88 > 1`. Dla 5 zdarzeń każdy kurs musi być średnio
o ok. 2,6% wyższy od uczciwego. Jeśli przewagi nie ma, narzędzie mówi to wprost.

## Wynik etapu 1 (3.12.2026)

Sezony robocze 2019/20–2024/25 (12 467 meczów), test końcowy 2025/26 (2058 meczów, uruchomiony raz).
Cenę STS zastępuje Bet365, bo archiwum kursów STS nie mamy. Ekstraklasa tylko w ocenie trafności.

- Rynek jest dokładniejszy od modelu: log-loss 1X2 0,980 do 0,997 (test: 0,991 do 1,006).
  Waga modelu w mieszance wychodzi lekko ujemna, a zysk z mieszania jest w granicach szumu.
- Typy, w których sam model widział przewagę, zwracały 0,94 zł z 1 zł przed podatkiem (test: 0,91).
- AKO po podatku, oceniane kursami zamknięcia: 3 zdarzenia 0,75–0,85 zł z 1 zł, 5 zdarzeń 0,67–0,82 zł.
- Kupony nad progiem opłacalności: 1–2 na wariant przez 6 sezonów, żaden nie trafiony; w teście zero.
- W teście „sam rynek” wyszedł na plus (1,07 i 1,28), ale to 48 i 47 kuponów, przedziały obejmują
  stratę, a wycena kursami zamknięcia daje 0,82 i 0,79. To szczęście, nie przewaga.

Wniosek: szanse w etapie 2 bierzemy z rynku bez marży, a typy wybieramy tam, gdzie STS płaci najbliżej
uczciwego kursu. Model Dixon-Coles nie wybiera typów. ProSoccer, Strefa i Claude muszą dopiero pokazać
na bieżących danych, że coś dodają. Sezon 2025/26 jest zużyty: następny test tylko na nowych meczach.

## Ustalenia dla wysokich AKO (3.12.2026)

- Backtest (`backtest.py ako`, 5 lig, 2019–2025), cel 1000, z 2 zł wraca średnio: kursy 1,3–1,7: 1,03 zł,
  1,7–2,5: 1,21 zł, 2,5–4,0: 1,37 zł. Im mniej zdarzeń, tym mniej razy płacimy marżę.
- ProSoccer (`prosoccer_history.py`, 5632 mecze z Wayback, 2019–2026): waga obok kursów ok. zero; typy 72%+ wchodzą
  w 60%, jak wskazują kursy. Pokazujemy go, ale nie wpływa na wybór.
- Strefa Inspiracji: `/strefa-inspiracji/kupony` ma pełną treść kuponów (`.bet-ticket-short`) i filtr kursu 2–10 000,
  ale ładuje ją JavaScript (potrzebny Playwright). 227 najczęściej kopiowanych z kursem 100+: mediana 19 zdarzeń,
  kurs ok. 1200, połowa zdarzeń poniżej 1,27.

## Próg kursu i zgoda źródeł (3.12.2026)

- Najpewniejsze typy z 5 lig, sezony 2014/15–2024/25, ok. 530 kolejek, ceny Bet365. Weszło: 8 zdarzeń od 1,25 (kurs ok. 14) 6,2%,
  6 od 1,50 (kurs ok. 14) 4,8%, 10 od 1,35 (kurs ok. 56) 2,3%, 10 od 1,50 (kurs ok. 104) 0,6%. O szansie decyduje kurs łączny,
  nie liczba zdarzeń. Poniżej 1,25 zwrot na jednostkę kursu jest najgorszy, stąd próg 1,30.
- ProSoccer: typy po 1,45–1,70 wchodziły w 60–62% niezależnie od tego, czy był bardziej, czy mniej pewny niż kursy.
- LLM na mundialu 2026 dorównywały kursom, ale ich nie biły: arXiv 2607.17765 (Claude, błąd Briera 0,4705, rynek 0,4688)
  i arXiv 2607.24573. Wniosek: LLM do odrzucania typów z konkretnym powodem i do uzasadnień, nie do szacowania szans.
- Inne prognozy: Forebet odrzuca automatyczne pobieranie (403, nie obchodzimy), ClubElo nie odpowiada,
  API-Football ma prognozy z procentami, ale wymaga konta; do sprawdzenia.

## Przegląd 12 serwisów z prognozami (3.12.2026)

- Blokują automaty (403, nie obchodzimy): Forebet, PredictZ, SoccerStats, Betimate. Understat: przerwa techniczna.
- Zulubet: procenty 1X2, średnie kursy i archiwum dzienne. Gorszy od kursów (log loss 0,982 wobec 0,914 i 1,022 wobec 0,941).
  Typy z szansą 60%+ i kursem 1,30+, którym Zulubet dawał poniżej 50%, wchodziły rzadziej, niż wynikało z kursów:
  weekendy 22.08–29.11.2026 56,2% wobec 66,5% (112 typów), 1.11.2025–24.05.2026 62,2% wobec 67,2% (246 typów).
  Zgoda Zulubet (60%+) pomogła w pierwszym okresie (75,6% wobec 67,1%), w drugim nie (68,0% wobec 67,1%).
  Nadaje się na głos przeciw, nie za. W naszych ligach takich sprzeciwów było tylko 13, więc tam to niepotwierdzone.
- Statarea: procenty 1X2, 1,5/2,5/3,5 gola i „obie strzelą”. Starsze dni zwracają stronę z dzisiaj, więc historii nie ma;
  na 41 meczach z jednego dnia nic nie widać. Do sprawdzenia tylko na bieżąco.
- Vitibet: procenty 1X2 na 4 dni, archiwum zabronione w robots.txt. Kickoff.ai: procenty 1X2, ale tylko kilka meczów czołowych lig.
- xGscore: przewidywane gole drużyn w czołowych ligach. FootyStats: statystyki i kursy zamiast własnych szans na wynik. SoccerVital: nie zbadany w szczegółach.
