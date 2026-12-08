# Backlog

Kolejność = priorytet. Ukończone rzeczy przenosimy do „Zrobione” z datą.
„Zrobione” to także dziennik zmian w zakładce Pomoc: jedna linia na zmianę, zrozumiała dla użytkownika.

## Po 1.0

- [ ] **Więcej testów:** dziś są 83 testy Pythona (wycena, kupony, API, tłumaczenia). Brakuje testów strony (kliknięcia: kupon, filtry, poprawianie kuponu, przełącznik języka), okna STS (`stsokno.py` na podstawionej przeglądarce) i uruchomienia paczki na Macu i Linuksie.
- [ ] Sprawdzić na piątkowych kursach rynkowych, ile typów STS ma cenę powyżej uczciwej.
- [ ] Po kilku tygodniach (ok. 300 meczów z wynikiem) ocenić Statareę względem kursów i sprzeciwy Zulubet w naszych ligach.
- [ ] **Filtr Claude:** newsy o meczach z listy (kontuzje, rotacja, motywacja), odrzucenie typu tylko z powodem i źródłem.
- [ ] API-Football jako trzecie źródło prognoz (użytkownik zakłada darmowe konto, klucz w zmiennej środowiskowej).
- [ ] Ranking graczy z Inspiracji według zysku, nie skuteczności (wymaga zapisywania, kto postawił; teraz tego nie robimy).
- [ ] Więcej lig i rynków (handicap, połowy; połowy wymagają wyników do przerwy).

## Pomysły użytkownika

- Tabele Kursy i Statystyki jako karty na telefonie. Ma sens dopiero, gdy program da się otworzyć z telefonu (dziś serwer słucha tylko na tym komputerze).

## Zrobione

### 1.0.1

- 2026-12-08: nazwa paczki zawiera numer wersji (np. `AkuBetLab-1.0.1-Windows.zip`); program w środku nadal nazywa się `AkuBetLab.exe`.
- 2026-12-08: README po angielsku i po polsku: pomocnik do gry w STS, skąd nazwa AkuBetLab, zrzuty ekranu.

### 1.0.0

- 2026-12-08: paczka Windows sprawdzona; wydanie 1.0.0 i publiczne repo.
- 2026-12-08: test prawdziwego kuponu online w STS przeszedł.
- 2026-12-08: okno STS otwiera się w domyślnej przeglądarce (Brave, Chrome, Edge); zakładka Kupony nazywa się teraz Zagrane; kupon można poprawić w okienku (stawka, tryb, kursy, usunięcie typu).
- 2026-12-07: „Zagraj online” otwiera STS w osobnym oknie przeglądarki i sam wpisuje tam kupon z aktualnymi kursami STS i stawką. Zakład klikasz sam, a kupon trafia do historii po „Postawiony w STS: zapisz online”.
- 2026-12-07: Kursy i Inspiracje: pole w nagłówku zaznacza albo odznacza widoczne typy; „Dodaj pierwsze” zastępuje inny typ z tego samego meczu zamiast go pomijać; szary kwadrat oznacza mecz, z którego inny typ jest już na kuponie.
- 2026-12-07: Pomoc: dział „O projekcie” z ostrzeżeniem przed hazardem i telefonem zaufania, link do postawienia kawy i dział „Licencja i autor”.
- 2026-12-07: wygodniej na telefonie (zwarty nagłówek, zakładki w jednym przewijanym rzędzie, czat jako kółko, sama ikona języka, sam wiek kursów, strzałki przy zakładkach) i z klawiatury (link „Przejdź do treści”, większe pola wyboru).
- 2026-12-07: zakładka Strefa nazywa się teraz Inspiracje (stare dane przechodzą same); opisy zakładek szersze; AKO i Inspiracje pokazują źródła danych z linkami.
- 2026-12-07: pusta zakładka AKO mówi, ilu typom brakuje głosów źródeł i ile ma prognozę ProSoccer.
- 2026-12-07: wersje językowe: polski, angielski i ukraiński z przełącznikiem w nagłówku; liczby, kwoty i daty w formacie wybranego języka; czat AI odpowiada w tym języku; nowy font Fira Sans.
- 2026-12-07: wykres bilansu Twoich kuponów w Statystykach (razem, online, offline); przycisk „Odśwież dane” działa też z blokerem reklam.
- 2026-12-04: historia kursów: kolumna „Zmiana” w zakładce Kursy i kolejne kursy po najechaniu myszką.

### 0.1.0

- 2026-12-04: nowa nazwa programu: AkuBetLab (wcześniej STS Aku).
- 2026-12-04: numer wersji obok nazwy programu i w dzienniku zmian.
- 2026-12-04: czat AI działa też z modelem na własnym komputerze lub w sieci domowej (Ollama, LM Studio).
- 2026-12-04: gotowa paczka z plikiem AkuBetLab.exe, instrukcja instalacji na każdy system i licencja MIT.
- 2026-12-04: przycisk „Mecz się nie odbył” na kuponie: typ liczy się po kursie 1,00, a reszta kuponu gra dalej.
- 2026-12-04: data kursu po najechaniu myszką; żółty kupon sam sprawdza swoje kursy w STS co 30 sekund i przed zagraniem.
- 2026-12-04: Czat AI w pływającym oknie na każdej zakładce; umie filtrować listy, układać żółty kupon, zapisać kupon offline i odświeżyć dane.
- 2026-12-04: Czat AI z dostępem do zebranych danych; do wyboru Claude, ChatGPT, Gemini, Mistral albo OpenRouter.
- 2026-12-04: uruchamianie dwuklikiem (AkuBetLab.bat) oraz zakładanie i usuwanie automatu z zakładki Automaty.
- 2026-12-04: wyniki także ze Statarei, dzięki temu same rozliczają się też mecze pucharowe.
- 2026-12-04: zakładka Statystyki: pieniądze, trafienia, trafność źródeł i zebrane dane; podsumowanie pod listą kuponów.
- 2026-12-04: Kupony i Symulator: data zawarcia, plakietki stanu i rodzaju, filtry, szukanie drużyny i sortowanie.
- 2026-12-04: nazwa programu: STS Aku.
- 2026-12-04: zakładka Pomoc: instrukcja, źródła danych i dziennik zmian.
- 2026-12-04: zakładka Automaty: godziny pobierania, kupony ze Strefy, liczba kuponów, stawka i strategie symulatora, włączanie i wyłączanie.
- 2026-12-04: harmonogram Windows: kupony ze Strefy i dane pobierają się same, na początek codziennie o 10:00.
- 2026-12-03: symulator: 7 strategii na papierze, bilans i trafienia względem wyliczonych szans.
- 2026-12-03: przycisk „Odśwież dane”, usuwanie kuponów, rozliczanie po każdej zbiórce.
- 2026-12-03: Kursy: zaznaczanie typów, dodawanie pierwszych N, sortowanie i filtry w kolumnach.
- 2026-12-03: Zulubet jako głos przeciw, Statarea na próbę bez głosu, lista odrzuconych typów.
- 2026-12-03: Strefa: sortowanie, filtry w kolumnach, zaznaczanie typów, mecze spoza naszych lig, ręczny wynik.
- 2026-12-03: stawka i usuwanie typów w propozycjach, kupony online i offline.
- 2026-12-03: AKO według zgody źródeł zamiast pod zadany kurs.
- 2026-12-03: front (FastAPI, React, shadcn/ui): kursy, AKO, Strefa, kupony, jasny i ciemny motyw.
- 2026-12-03: kupony ze Strefy Inspiracji, najczęstsze typy w kuponach z kursem 100+.
- 2026-12-03: podwójna szansa, gole, obie strzelą, gole drużyn z kanału danych STS.
- 2026-12-03: generator AKO pod zadany kurs, 19 lig, ocena ProSoccer.
- 2026-12-03: backtest, zbieranie danych, blokada kluczy.
