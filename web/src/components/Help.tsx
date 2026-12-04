import { ExternalLink } from "lucide-react"
import type { ReactNode } from "react"

import { Note, Title } from "@/components/bits"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi } from "@/lib/api"

const SECTIONS = [["start", "Od czego zacząć"], ["uruchamianie", "Uruchamianie i ustawienia"], ["czat", "Czat AI"], ["zakladki", "Zakładki"], ["droga", "Droga danych"], ["zrodla", "Źródła"],
  ["typy", "Wybór typów"], ["slowa", "Co znaczą liczby"], ["pliki", "Pliki i kłopoty"], ["zmiany", "Dziennik zmian"]]

const TABS = [
  ["Kursy", "Wszystkie typy z najbliższych meczów. Filtrujesz, sortujesz i zaznaczasz na żółty kupon."],
  ["AKO", "Gotowe propozycje: rozsądny (do 8 typów), odważny (do 12) i tasiemiec (do 30). Możesz usunąć typ i zmienić stawkę."],
  ["Strefa", "Typy, które powtarzają się w kuponach innych graczy STS."],
  ["Kupony", "Twoja historia, osobno online i offline, z bilansem."],
  ["Symulator", "Kupony, które program sam gra na papierze, żeby porównać strategie."],
  ["Statystyki", "Pieniądze i trafienia według rodzaju kuponu, trafność źródeł i ilość zebranych danych."],
  ["Automaty", "Godziny pobierania danych i ustawienia symulatora."],
]

const SOURCES = [
  ["STS", "https://www.sts.pl", "mecze, kursy, popularne typy", "Kurs na kuponie. Gdy nie ma kursów rynkowych, także szansa."],
  ["Strefa Inspiracji STS", "https://www.sts.pl/strefa-inspiracji/lobby", "kupony graczy, bez danych osób", "Głos za, gdy typ jest na co najmniej 2 kuponach. Głos przeciw, gdy częściej grany jest typ przeciwny."],
  ["football-data.co.uk", "https://www.football-data.co.uk/", "średnie kursy wielu bukmacherów", "Szansa dla wyniku meczu, podwójnej szansy i 2,5 gola. Głos „cena”, gdy STS płaci więcej, niż wynika z rynku."],
  ["ProSoccer", "https://www.prosoccer.gr/en/football/predictions/", "prognozy w procentach i wyniki meczów", "Głos za albo przeciw. Wyniki rozliczają kupony."],
  ["Zulubet", "https://www.zulubet.com/", "prognozy wyniku meczu", "Tylko głos przeciw."],
  ["Statarea", "https://www.statarea.com/predictions", "prognozy w procentach i wyniki meczów", "Prognozy na razie na próbę, bez wpływu na typy. Wyniki rozliczają mecze, których nie ma ProSoccer."],
]

const WORDS = [
  ["Szansa", "Wyliczona z kursów po odjęciu marży bukmachera. Głosy źródeł jej nie zmieniają."],
  ["Cena", "O ile kurs STS jest lepszy albo gorszy od uczciwego. Minus oznacza, że w długim okresie tracisz. Zwykle jest minus."],
  ["Średnio wraca", "Ile średnio wraca z kuponu po podatku, gdyby zagrać go bardzo wiele razy."],
  ["Wygrana po podatku", "Od stawki odchodzi 12% podatku, a gdy wygrana przekracza 2280 zł, jeszcze 10% z całości."],
  ["Online i offline", "Online stawiasz sam w STS, a tu tylko zapisujesz. Offline jest na papierze, bez pieniędzy."],
]

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4">
      <h3 className="mb-2 font-heading text-xl font-bold">{title}</h3>
      {children}
    </section>
  )
}

const Terms = ({ rows }: { rows: string[][] }) => (
  <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[11rem_1fr] sm:gap-y-2">
    {rows.map(([a, b]) => (
      <div key={a} className="contents"><dt className="font-semibold">{a}</dt><dd className="mb-2 max-w-[70ch] sm:mb-0">{b}</dd></div>
    ))}
  </dl>
)

function Changes() {
  const { data, error } = useApi<{ version: string | null; day: string; text: string }[]>("changes")
  if (error) return <Note error>{error}</Note>
  const groups = [...new Set(data?.map((x) => `${x.version ?? ""}|${x.day}`))].map((g) => g.split("|"))
  return groups.map(([v, d], i) => (
    <div key={v + d} className="mb-4">
      {v && v !== groups[i - 1]?.[0] && <h3 className="mb-2 font-heading text-xl font-bold">Wersja {v}</h3>}
      <h4 className="font-semibold">{new Date(d).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" })}</h4>
      <ul className="mt-1 max-w-[75ch] list-disc space-y-1 pl-5">
        {data!.filter((x) => x.day === d && (x.version ?? "") === v).map((x) => <li key={x.text} className="first-letter:uppercase">{x.text}</li>)}
      </ul>
    </div>
  ))
}

export function Help() {
  return (
    <section>
      <Title hint="Jak działa AkuBetLab, skąd bierze dane i co się ostatnio zmieniło.">Pomoc</Title>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Spis treści" className="flex flex-wrap gap-x-4 gap-y-1 lg:sticky lg:top-4 lg:flex-col">
          {SECTIONS.map(([id, name]) => <a key={id} href={`#${id}`} className="rounded-sm font-medium text-primary underline-offset-4 hover:underline">{name}</a>)}
        </nav>
        <div className="grid min-w-0 grid-cols-1 gap-9">
          <Part id="start" title="Od czego zacząć">
            <ol className="max-w-[70ch] list-decimal space-y-1 pl-5">
              <li>Sprawdź na górze wiek kursów. Po 12 godzinach są za stare i wtedy kliknij „Odśwież dane”. Wiek pojedynczego kursu zobaczysz, gdy zatrzymasz na nim myszkę.</li>
              <li>Kursy na żółtym kuponie program sprawdza w STS sam co 30 sekund i jeszcze raz po kliknięciu „Zagraj”. Gdy któryś się zmieni, najpierw Ci to pokaże.</li>
              <li>Weź propozycję z zakładki AKO albo zaznacz własne typy w Kursach lub Strefie.</li>
              <li>Ustaw stawkę i wybierz „Zagraj offline”, jeśli chcesz tylko sprawdzić pomysł.</li>
              <li>„Zagraj online” zapisuje kupon i pokazuje linki do meczów. Zakład w STS stawiasz sam.</li>
              <li>Wyniki wpadają przy kolejnym pobraniu danych, a kupony rozliczają się same.</li>
            </ol>
          </Part>
          <Part id="uruchamianie" title="Uruchamianie i ustawienia">
            <ol className="max-w-[70ch] list-decimal space-y-1 pl-5">
              <li>Kliknij dwa razy „AkuBetLab” w folderze programu. Pierwsze uruchomienie może trwać dłużej.</li>
              <li>Strona otworzy się sama. Czarne okno zostaw otwarte, bo jego zamknięcie wyłącza program.</li>
              <li>W zakładce Automaty załóż automat i ustaw godziny. Dane będą się pobierać także przy zamkniętym programie.</li>
              <li>Kliknij „Czat AI” w prawym dolnym rogu i wklej klucz API wybranej firmy, jeśli chcesz rozmawiać z AI. Reszta programu działa bez niego.</li>
            </ol>
          </Part>
          <Part id="czat" title="Czat AI">
            <p className="max-w-[70ch]">
              Okno otwierasz i zamykasz przyciskiem w prawym dolnym rogu, na każdej zakładce. Na komputerze możesz je przesunąć, łapiąc za górny pasek.
              AI widzi otwartą zakładkę, jej filtry i żółty kupon. Możesz poprosić na przykład:
            </p>
            <ul className="mt-2 max-w-[70ch] list-disc space-y-1 pl-5">
              <li>„Pokaż mecze Bundesligi z szansą od 65%”. Ustawi filtry w zakładce Kursy.</li>
              <li>„Ułóż kupon z 5 typów za 2 zł” albo „wyrzuć z kuponu Bolognę”. Zmieni żółty kupon, a zmianę możesz cofnąć.</li>
              <li>„Zapisz go offline”. Kupon trafi do historii na papierze.</li>
              <li>„Pokaż tylko przegrane kupony”, „odśwież dane”, „rozlicz kupony”.</li>
            </ul>
            <p className="mt-2 max-w-[70ch]">
              Zamiast płatnej firmy możesz podłączyć model z własnego komputera: w ustawieniach czatu wybierz „Lokalny model”. Potrzebny jest program Ollama albo LM Studio
              i model z obsługą narzędzi (tools). Ustaw w tym programie kontekst co najmniej 16 tysięcy tokenów, bo inaczej model gubi część danych.
            </p>
            <p className="mt-2 max-w-[70ch]">AI nie gra online, nie kasuje kuponów i nie zmienia automatów ani kluczy.</p>
          </Part>
          <Part id="zakladki" title="Zakładki"><Terms rows={TABS} /></Part>
          <Part id="droga" title="Droga danych">
            <ol className="max-w-[70ch] list-decimal space-y-1 pl-5">
              <li><b>Start.</b> Harmonogram zadań Windows uruchamia pobieranie o godzinach z zakładki Automaty. To samo, ale bez nowych kuponów ze Strefy, robi „Odśwież dane”.</li>
              <li><b>Pobieranie.</b> Program pyta po kolei źródła z tabeli niżej. Awaria jednego nie zatrzymuje reszty.</li>
              <li><b>Łączenie.</b> Ten sam mecz nazywa się wszędzie inaczej, więc program łączy go po drużynach i godzinie. Niepewne pary pomija.</li>
              <li><b>Ocena.</b> Każdy typ dostaje szansę z kursów i głosy źródeł.</li>
              <li><b>Kupony.</b> Z najlepszych typów powstają propozycje AKO i kupony symulatora.</li>
              <li><b>Rozliczenie.</b> Wyniki po 90 minutach zamykają kupony. Jeden nietrafiony typ przegrywa cały kupon.</li>
            </ol>
          </Part>
          <Part id="zrodla" title="Źródła">
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table className="text-base">
                <TableHeader><TableRow><TableHead>Skąd</TableHead><TableHead>Co bierzemy</TableHead><TableHead>Na co to wpływa</TableHead></TableRow></TableHeader>
                <TableBody>
                  {SOURCES.map(([a, url, b, c]) => (
                    <TableRow key={a}>
                      <TableCell className="align-top font-medium">
                        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm text-primary underline underline-offset-2">
                          {a} <ExternalLink className="size-3.5" aria-label="(nowa karta)" />
                        </a>
                      </TableCell>
                      <TableCell className="min-w-44 align-top whitespace-normal">{b}</TableCell>
                      <TableCell className="min-w-64 align-top whitespace-normal">{c}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="mt-2 max-w-[70ch] text-muted-foreground">Program nie loguje się na Twoje konto STS. AI działa tylko w czacie i nie wpływa na szanse ani propozycje. Pytając ją, wysyłasz wybranej firmie rozmowę oraz dane potrzebne do odpowiedzi, także swoje kupony.</p>
          </Part>
          <Part id="typy" title="Wybór typów">
            <p className="max-w-[70ch]">Typ trafia do propozycji AKO, gdy spełnia wszystkie warunki:</p>
            <ul className="my-2 max-w-[70ch] list-disc space-y-1 pl-5">
              <li>szansa co najmniej 60% i kurs co najmniej 1,30,</li>
              <li>co najmniej 2 głosy za spośród: ProSoccer, Strefa, cena,</li>
              <li>żadnego głosu przeciw,</li>
              <li>tylko jeden typ z meczu i nigdy „12”, czyli „nie będzie remisu”.</li>
            </ul>
            <p className="max-w-[70ch]">
              Strategie „bez źródeł” w symulatorze pomijają głosy i biorą po prostu najbardziej prawdopodobne typy. Dzięki temu zobaczysz, czy zgoda źródeł naprawdę coś daje.
              Na danych historycznych prognozy ProSoccer nie poprawiały trafności ponad to, co mówią kursy.
            </p>
          </Part>
          <Part id="slowa" title="Co znaczą liczby"><Terms rows={WORDS} /></Part>
          <Part id="pliki" title="Pliki i kłopoty">
            <Terms rows={[
              ["Strona się nie otwiera", "Uruchom „AkuBetLab” w folderze programu. Adres to http://127.0.0.1:8765, tylko na tym komputerze."],
              ["Baza", "akubetlab.db w folderze danych programu. Nie używaj jednej bazy na dwóch komputerach naraz."],
              ["Pobieranie z błędem", "Zwykle wystarczy spróbować później. Szczegóły: %LOCALAPPDATA%\\akubetlab, pliki harmonogram.log i collect.log."],
              ["Brak wyniku meczu", "Zdarza się w pucharach, gdy mogła być dogrywka. Po meczu w kuponie pojawi się pole, w które wpiszesz wynik po 90 minutach."],
              ["Symulator nie zagrał", "W najbliższej dobie było za mało pasujących meczów albo są już na wcześniejszym kuponie tej strategii."],
            ]} />
          </Part>
          <Part id="zmiany" title="Dziennik zmian"><Changes /></Part>
        </div>
      </div>
    </section>
  )
}
