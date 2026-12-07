# Instalacja AkuBetLab

**Brak podpisu cyfrowego.** Program nie ma podpisu cyfrowego (certyfikatu), bo jest płatny. Dlatego Windows i Mac ostrzegą przy pierwszym uruchomieniu.
Ostrzeżenie mówi tylko, że system nie zna autora. Nie potwierdza ani nie wyklucza, że plik jest bezpieczny, więc:

- pobieraj program wyłącznie z zakładki **Releases** tego projektu,
- nie wyłączaj z jego powodu antywirusa ani zabezpieczeń systemu,
- jeśli nie ufasz gotowej paczce, uruchom program z kodu źródłowego (na końcu tej strony).

| System | Plik | Stan |
|---|---|---|
| Windows 10 i 11 (64-bit) | `AkuBetLab-X.Y.Z-Windows.zip` | główny system, tu program powstaje |
| Mac z procesorem Apple (M1 i nowsze) | `AkuBetLab-X.Y.Z-Mac-Apple-Silicon.tar.gz` | eksperymentalny, bez automatu pobierania |
| Linux (64-bit, z pulpitem) | `AkuBetLab-X.Y.Z-Linux-x64.tar.gz` | eksperymentalny, bez automatu pobierania |

X.Y.Z w nazwie pliku to numer wersji, np. `AkuBetLab-1.0.1-Windows.zip`.

Na Macu z procesorem Intel gotowej paczki nie ma. Zostaje uruchomienie z kodu.

## Windows

1. Pobierz `AkuBetLab-X.Y.Z-Windows.zip`.
2. Kliknij plik prawym przyciskiem, wybierz **Wyodrębnij wszystkie** i wskaż stały folder, np. `Dokumenty`. Nie uruchamiaj programu z wnętrza ZIP-a.
3. Otwórz folder `AkuBetLab` i kliknij dwa razy **AkuBetLab**.
4. Gdy pojawi się „System Windows ochronił ten komputer”, kliknij **Więcej informacji**, a potem **Uruchom mimo to**.
5. Strona otworzy się sama. Czarne okno zostaw otwarte, bo jego zamknięcie wyłącza program.

Kłopoty:

- **Nie ma przycisku „Uruchom mimo to”.** Na części komputerów z Windows 11 działa inteligentna kontrola aplikacji, która blokuje niepodpisane programy bez wyjątków.
  Nie wyłączaj jej dla tego programu. Uruchom go z kodu źródłowego.
- **Antywirus usunął plik.** Niepodpisane programy z Pythona bywają mylnie oznaczane. Porównaj sumę kontrolną (niżej) i zgłoś to w zakładce Issues.
- **Przeniesiony folder.** Po przeniesieniu programu usuń i załóż ponownie automat w zakładce Automaty, bo pamięta on stare miejsce.

## Mac

1. Pobierz `AkuBetLab-X.Y.Z-Mac-Apple-Silicon.tar.gz` i kliknij go dwa razy, żeby go rozpakować.
2. Kliknij dwa razy **AkuBetLab** w rozpakowanym folderze. Mac odmówi, bo nie zna autora. Zamknij komunikat i nie przenoś pliku do kosza.
3. Otwórz **Ustawienia systemowe → Prywatność i ochrona**, zjedź na dół i przy „AkuBetLab” kliknij **Otwórz mimo to**. Potwierdź hasłem.
4. Otworzy się okno Terminala, a po chwili strona programu. Terminal zostaw otwarty.

Przy zapisie klucza AI Mac może zapytać o dostęp do pęku kluczy. Tam klucz jest przechowywany.

## Linux

1. Pobierz `AkuBetLab-X.Y.Z-Linux-x64.tar.gz` i rozpakuj.
2. Otwórz terminal w folderze `AkuBetLab` i wpisz `./"AkuBetLab"`. Linux nie wymaga podpisu, więc ostrzeżenia nie będzie.
3. Gdy zobaczysz „Permission denied”, wpisz najpierw `chmod +x "AkuBetLab"`.
4. Jeśli strona nie otworzy się sama, wejdź na <http://127.0.0.1:8765>.

Czat AI potrzebuje magazynu haseł (GNOME Keyring albo KWallet). Reszta programu działa bez niego.

## Pierwsze kroki

1. Kliknij **Odśwież dane**. Pierwsze pobranie trwa kilka minut.
2. Na Windows załóż automat w zakładce **Automaty**. Będzie pobierał dane codziennie, a także kupony graczy potrzebne do propozycji AKO.
3. Jeśli chcesz rozmawiać z AI, kliknij **Czat AI** i wklej własny klucz API. Za odpowiedzi płacisz wybranej firmie. Za darmo działa model z własnego komputera (Ollama, LM Studio).

## Sprawdzenie pobranego pliku

Obok paczek leży `SHA256SUMS.txt`. Suma Twojego pliku powinna być identyczna:

- Windows (PowerShell): `Get-FileHash AkuBetLab-X.Y.Z-Windows.zip`
- Mac: `shasum -a 256 AkuBetLab-X.Y.Z-Mac-Apple-Silicon.tar.gz`
- Linux: `sha256sum AkuBetLab-X.Y.Z-Linux-x64.tar.gz`

To sprawdza, czy plik pobrał się bez zmian. Podpisu cyfrowego nie zastępuje.

## Aktualizacja i usuwanie

- **Aktualizacja:** zamknij program, pobierz nową paczkę i podmień folder w tym samym miejscu. Baza, kupony i klucz są gdzie indziej, więc zostaną.
- **Dane programu:** Windows `%LOCALAPPDATA%\akubetlab`, Mac `~/Library/Application Support/akubetlab`, Linux `~/.local/share/akubetlab`.
- **Usuwanie:** najpierw usuń klucz w ustawieniach czatu i automat w zakładce Automaty, potem skasuj folder programu i folder danych.

## Z kodu źródłowego

Potrzebne są [Python 3.11+](https://www.python.org/downloads/) i [Node.js 24](https://nodejs.org/).

Windows, w folderze projektu: `powershell -ExecutionPolicy Bypass -File web/build.ps1`, a potem dwuklik na `AkuBetLab.bat`.

Mac i Linux, w folderze projektu:

```sh
(cd web && npm ci && npm run build)
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python api.py
```

Uruchomiony z kodu program trzyma bazę w folderze `data` obok kodu.
