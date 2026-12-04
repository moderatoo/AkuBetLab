import { Moon, Sun } from "lucide-react"
import { Tooltip } from "radix-ui"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import type { Slip } from "@/components/bits"
import { Automation } from "@/components/Automation"
import { Chat, type Action } from "@/components/Chat"
import { Coupons } from "@/components/Coupons"
import { Help } from "@/components/Help"
import { Odds } from "@/components/Odds"
import { Proposals } from "@/components/Proposals"
import { Refresh, refreshData } from "@/components/Refresh"
import { Simulator } from "@/components/Simulator"
import { Stats } from "@/components/Stats"
import { Strefa } from "@/components/Strefa"
import { useTheme } from "@/components/theme-provider"
import type { Mode } from "@/components/play"
import { Ticket } from "@/components/Ticket"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { announceFresh, call, key, useApi, type Leg } from "@/lib/api"
import { isViewTab, replaceView, setView, VIEWS } from "@/lib/view"

const TABS = [["kursy", "Kursy"], ["ako", "AKO"], ["strefa", "Strefa"], ["kupony", "Kupony"], ["symulator", "Symulator"],
  ["statystyki", "Statystyki"], ["automaty", "Automaty"], ["pomoc", "Pomoc"]]

const isBetting = (tab: string) => !["statystyki", "automaty", "pomoc"].includes(tab) // tam kupon tylko zabieralby miejsce

type Status = { version: string; age: number | null; stale_after: number; matches: number }

function stored(): Leg[] {
  try {
    const x = JSON.parse(localStorage.getItem("kupon") ?? "[]")
    return Array.isArray(x) ? x : []
  } catch {
    return []
  }
}

function describe(s: Status) {
  if (s.age === null) return "Brak kursów"
  const age = s.age < 1 ? `${Math.round(s.age * 60)} min` : `${Math.round(s.age)} h`
  return `Mecze: ${s.matches}, kursy sprzed ${age}${s.age > s.stale_after ? ", za stare" : ""}`
}

function ThemeButton() {
  const { theme, setTheme } = useTheme()
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <button onClick={() => setTheme(dark ? "light" : "dark")}
      className="flex items-center gap-2 rounded-md bg-black/25 px-3 py-1.5 font-medium hover:bg-black/40">
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      {dark ? "Jasny motyw" : "Ciemny motyw"}
    </button>
  )
}

export default function App() {
  const [picks, setPicks] = useState<Leg[]>(stored)
  const [stake, setStake] = useState("2")
  const [tab, setTab] = useState("kursy")
  const [last, setLast] = useState<number>()
  const { data: status } = useApi<Status>("status")
  useEffect(() => localStorage.setItem("kupon", JSON.stringify(picks)), [picks])

  const slip: Slip = {
    has: (k) => picks.some((x) => key(x) === k),
    // jeden typ na mecz: nowy zastepuje poprzedni
    toggle: (x) =>
      setPicks((ps) => (ps.some((p) => key(p) === key(x)) ? ps.filter((p) => key(p) !== key(x)) : [...ps.filter((p) => p.match !== x.match), x])),
    add: (xs) => setPicks((ps) => [...ps, ...xs.filter((x) => !ps.some((p) => p.match === x.match))]),
  }
  const played = (mode: Mode, id: number) => {
    setLast(id)
    setView("kupony", VIEWS.kupony) // filtr nie moze ukryc nowego kuponu
    if (mode === "online") setTab("kupony") // tam sa linki do meczow w STS
  }
  const stale = status && (status.age === null || status.age > status.stale_after)
  const betting = isBetting(tab)

  /** Wykonuje na stronie to, o co poprosilo AI. Zwraca, co sie naprawde udalo. */
  async function act(actions: Action[]) {
    const done: string[] = []
    let to = tab
    for (const a of actions)
      try {
        if (a.kind === "view") {
          to = a.tab
          if (a.filters && isViewTab(a.tab)) replaceView(a.tab, a.filters)
          done.push(`Otwarta zakładka ${TABS.find(([v]) => v === a.tab)?.[1]}${a.filters ? " z nowymi filtrami" : ""}`)
        } else if (a.kind === "slip") {
          const before = { picks, stake }
          setPicks(a.picks)
          setStake(String(a.stake).replace(".", ","))
          if (!isBetting(to)) to = "kursy"
          done.push(a.picks.length ? `Żółty kupon ułożony, typów: ${a.picks.length}` : "Żółty kupon wyczyszczony")
          if (before.picks.length)
            toast("AI zmieniło Twój żółty kupon", { duration: 15000, action: { label: "Cofnij", onClick: () => {
              setPicks(before.picks)
              setStake(before.stake)
            } } })
        } else if (a.kind === "offline") {
          const picks = a.picks.map(({ match, market, pick }) => ({ match, market, pick }))
          const { id } = await call<{ id: number }>("coupons", { picks, stake: a.stake, mode: "offline", style: "wlasny" })
          played("offline", id)
          to = "kupony"
          done.push(`Kupon ${id} zapisany offline`)
        } else if (a.what === "odswiez_dane") {
          refreshData()
          done.push("Uruchomione pobieranie danych, potrwa kilka minut")
        } else {
          const { open } = await call<{ open: number }>("settle", {})
          announceFresh()
          done.push(`Kupony rozliczone, w grze zostało: ${open}`)
        }
      } catch (e) {
        done.push(`Nie udało się: ${(e as Error).message}`)
      }
    setTab(to)
    return done
  }
  return (
    <Tooltip.Provider delayDuration={500}><Tabs value={tab} onValueChange={setTab} className="gap-0">
      <header className="pitch text-white">
        <div className="mx-auto flex max-w-[1700px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-5">
          <div className="flex items-baseline gap-3">
            <h1 className="font-heading text-4xl font-bold">AkuBetLab</h1>
            {status && <button title="Dziennik zmian" className="rounded-sm text-sm underline-offset-4 hover:underline" onClick={() => {
              setTab("pomoc")
              setTimeout(() => document.getElementById("zmiany")?.scrollIntoView(), 300) // dziennik doczytuje sie po otwarciu zakladki
            }}>wersja {status.version}</button>}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {status && <span className={stale ? "rounded-md bg-ticket px-2 py-1 font-medium text-ink" : ""}>{describe(status)}</span>}
            <Refresh />
            <ThemeButton />
          </div>
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-none bg-transparent p-0 group-data-horizontal/tabs:h-auto">
            {TABS.map(([v, n]) => (
              <TabsTrigger key={v} value={v}
                className="h-auto flex-none rounded-t-lg rounded-b-none border-0 px-5 py-2 font-heading text-lg font-bold text-white hover:bg-black/20 hover:text-white data-active:bg-background data-active:text-foreground data-active:shadow-none data-active:hover:text-foreground dark:text-white dark:hover:text-white dark:data-active:bg-background dark:data-active:text-foreground">
                {n}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </header>
      <main className={`mx-auto grid w-full max-w-[1700px] grid-cols-1 items-start gap-6 px-4 pt-6 pb-24 ${betting ? "lg:grid-cols-[minmax(0,1fr)_340px]" : ""}`}>
        <div className="min-w-0">
          <TabsContent value="kursy" className="text-base"><Odds slip={slip} /></TabsContent>
          <TabsContent value="ako" className="text-base"><Proposals stake={stake} setStake={setStake} played={played} /></TabsContent>
          <TabsContent value="strefa" className="text-base"><Strefa slip={slip} /></TabsContent>
          <TabsContent value="symulator" className="text-base"><Simulator /></TabsContent>
          <TabsContent value="statystyki" className="text-base"><Stats /></TabsContent>
          <TabsContent value="automaty" className="text-base"><Automation /></TabsContent>
          <TabsContent value="pomoc" className="text-base"><Help /></TabsContent>
          <TabsContent value="kupony" className="text-base"><Coupons key={last} opened={last} /></TabsContent>
        </div>
        {betting && <Ticket picks={picks} remove={slip.toggle} clear={() => setPicks([])} stake={stake} setStake={setStake} played={played} />}
      </main>
      {betting && picks.length > 0 && (
        <a href="#kupon" className="sticky bottom-0 block bg-ticket p-3 text-center font-heading text-lg font-bold text-ink lg:hidden">
          Pokaż kupon ({picks.length})
        </a>
      )}
      <Chat tab={tab} picks={picks} stake={stake} act={act} />
      <Toaster position="top-center" />
    </Tabs></Tooltip.Provider>
  )
}
