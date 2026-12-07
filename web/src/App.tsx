import { ChevronLeft, ChevronRight, Languages, Moon, Sun } from "lucide-react"
import { Tooltip } from "radix-ui"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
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
import { Inspiracje } from "@/components/Inspiracje"
import { useTheme } from "@/components/theme-provider"
import type { Mode } from "@/components/play"
import { Ticket } from "@/components/Ticket"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { announceFresh, call, key, useApi, type Leg } from "@/lib/api"
import i18n, { lang, LANGS } from "@/lib/i18n"
import { isViewTab, replaceView, setView, VIEWS } from "@/lib/view"

const TABS = ["kursy", "ako", "inspiracje", "kupony", "symulator", "statystyki", "automaty", "pomoc"] as const
const tabName = (v: string) => i18n.t(`tab.${v as (typeof TABS)[number]}`)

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

/** Pelny opis i sam wiek kursow (na telefonie). */
function describe(s: Status) {
  const t = i18n.t
  if (s.age === null) return [t("status.none"), t("status.none")]
  const age = s.age < 1 ? t("status.min", { n: Math.round(s.age * 60) }) : t("status.h", { n: Math.round(s.age) })
  return [t("status.line", { n: s.matches, age }) + (s.age > s.stale_after ? t("status.stale") : ""), age]
}

/** Na telefonie zakladki przewijaja sie w bok; strzalki pokazuja, ze jest ich wiecej. */
function TabScroller({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const list = () => box.current?.querySelector<HTMLElement>("[role=tablist]")
  const update = () => {
    const l = list()
    if (l) setEdge({ left: l.scrollLeft > 4, right: l.scrollLeft + l.clientWidth < l.scrollWidth - 4 })
  }
  useEffect(() => {
    const l = list()
    update()
    l?.addEventListener("scroll", update)
    window.addEventListener("resize", update)
    return () => { l?.removeEventListener("scroll", update); window.removeEventListener("resize", update) }
  }, [])
  const move = (d: number) => list()?.scrollBy({ left: d * 160, behavior: "smooth" })
  const arrow = "absolute inset-y-0 z-10 flex w-10 items-center justify-center text-white sm:hidden [&>svg]:size-7 [&>svg]:rounded-full [&>svg]:bg-black/60 [&>svg]:p-1"
  return (
    <div ref={box} className="relative w-full">
      {children}
      {edge.left && <button type="button" tabIndex={-1} aria-label={t("tabsLeft")} onClick={() => move(-1)}
        className={`${arrow} left-0 bg-gradient-to-r from-[#14532d] to-transparent`}><ChevronLeft /></button>}
      {edge.right && <button type="button" tabIndex={-1} aria-label={t("tabsRight")} onClick={() => move(1)}
        className={`${arrow} right-0 bg-gradient-to-l from-[#14532d] to-transparent`}><ChevronRight /></button>}
    </div>
  )
}

const HEAD_BUTTON = "flex min-h-11 items-center gap-2 sm:min-h-0 rounded-md bg-black/25 px-3 py-1.5 font-medium hover:bg-black/40"

function LangSelect() {
  const { t } = useTranslation()
  return (
    <label className={`${HEAD_BUTTON} relative focus-within:ring-2 focus-within:ring-white`}>
      <Languages className="size-4" aria-hidden />
      <span className="sr-only">{t("lang")}</span>
      {/* na telefonie sama ikona: lista lezy na niej niewidoczna */}
      <select aria-label={t("lang")} value={lang()} onChange={(e) => i18n.changeLanguage(e.target.value)} className="field-sizing-content cursor-pointer bg-transparent outline-none dark:[color-scheme:dark] max-sm:absolute max-sm:inset-0 max-sm:opacity-0">
        {Object.entries(LANGS).map(([k, n]) => <option key={k} value={k} className="bg-background text-foreground">{n}</option>)}
      </select>
    </label>
  )
}

function ThemeButton() {
  const { theme, setTheme } = useTheme()
  const { t } = useTranslation()
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <button onClick={() => setTheme(dark ? "light" : "dark")} className={HEAD_BUTTON}>
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      <span className="max-sm:sr-only">{dark ? t("theme.light") : t("theme.dark")}</span>
    </button>
  )
}

export default function App() {
  const { t } = useTranslation() // zmiana jezyka odswieza cala strone, takze formaty liczb i dat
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
    // typ z listy zastepuje inny typ z tego samego meczu, tak jak przy zaznaczaniu
    add: (xs) => setPicks((ps) => [...ps.filter((p) => !xs.some((x) => x.match === p.match)), ...xs]),
    taken: (m) => picks.some((p) => p.match === m),
    remove: (xs) => setPicks((ps) => ps.filter((p) => !xs.some((x) => key(x) === key(p)))),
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
          done.push(t(a.filters ? "act.viewFiltered" : "act.view", { tab: tabName(a.tab) }))
        } else if (a.kind === "slip") {
          const before = { picks, stake }
          setPicks(a.picks)
          setStake(String(a.stake).replace(".", ","))
          if (!isBetting(to)) to = "kursy"
          done.push(a.picks.length ? t("act.slip", { count: a.picks.length }) : t("act.slipCleared"))
          if (before.picks.length)
            toast(t("act.slipChanged"), { duration: 15000, action: { label: t("act.undo"), onClick: () => {
              setPicks(before.picks)
              setStake(before.stake)
            } } })
        } else if (a.kind === "offline") {
          const picks = a.picks.map(({ match, market, pick }) => ({ match, market, pick }))
          const { id } = await call<{ id: number }>("coupons", { picks, stake: a.stake, mode: "offline", style: "wlasny" })
          played("offline", id)
          to = "kupony"
          done.push(t("act.offline", { id }))
        } else if (a.what === "odswiez_dane") {
          refreshData()
          done.push(t("act.refresh"))
        } else {
          const { open } = await call<{ open: number }>("settle", {})
          announceFresh()
          done.push(t("act.settled", { count: open }))
        }
      } catch (e) {
        done.push(t("act.failed", { msg: (e as Error).message }))
      }
    setTab(to)
    return done
  }
  return (
    <Tooltip.Provider delayDuration={500}><Tabs value={tab} onValueChange={setTab} className="gap-0">
      <a href="#tresc" className="sr-only z-50 rounded-md bg-ticket px-4 py-2 font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">{t("skip")}</a>
      <header className="pitch text-white">
        <div className="mx-auto flex max-w-[1700px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-5">
          <div className="flex items-baseline gap-3">
            <h1 className="font-heading text-3xl font-bold sm:text-4xl">AkuBetLab</h1>
            {status && <button title={t("changelog")} className="rounded-sm text-sm underline-offset-4 hover:underline" onClick={() => {
              setTab("pomoc")
              setTimeout(() => document.getElementById("zmiany")?.scrollIntoView(), 300) // dziennik doczytuje sie po otwarciu zakladki
            }}>{t("version", { v: status.version })}</button>}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {status && <span title={describe(status)[0]} className={stale ? "rounded-md bg-ticket px-2 py-1 font-medium text-ink" : ""}>
              <span className="max-sm:hidden">{describe(status)[0]}</span><span className="sm:hidden" aria-hidden>{describe(status)[1]}</span>
              <span className="sr-only sm:hidden">{describe(status)[0]}</span></span>}
            <Refresh />
            <LangSelect />
            <ThemeButton />
          </div>
          <TabScroller><TabsList className="h-auto w-full justify-start overflow-x-auto [scrollbar-width:none] sm:flex-wrap gap-1 rounded-none bg-transparent p-0 group-data-horizontal/tabs:h-auto">
            {TABS.map((v) => (
              <TabsTrigger key={v} value={v}
                className="h-auto flex-none rounded-t-lg rounded-b-none border-0 px-3 py-2 font-heading sm:px-5 text-lg font-bold text-white hover:bg-black/20 hover:text-white data-active:bg-background data-active:text-foreground data-active:shadow-none data-active:hover:text-foreground dark:text-white dark:hover:text-white dark:data-active:bg-background dark:data-active:text-foreground">
                {tabName(v)}
              </TabsTrigger>
            ))}
          </TabsList></TabScroller>
        </div>
      </header>
      <main id="tresc" tabIndex={-1} className={`mx-auto grid outline-none w-full max-w-[1700px] grid-cols-1 items-start gap-6 px-4 pt-6 pb-24 ${betting ? "lg:grid-cols-[minmax(0,1fr)_340px]" : ""}`}>
        <div className="min-w-0">
          <TabsContent value="kursy" className="text-base"><Odds slip={slip} /></TabsContent>
          <TabsContent value="ako" className="text-base"><Proposals stake={stake} setStake={setStake} played={played} /></TabsContent>
          <TabsContent value="inspiracje" className="text-base"><Inspiracje slip={slip} /></TabsContent>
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
          {t("showSlip", { n: picks.length })}
        </a>
      )}
      <Chat tab={tab} picks={picks} stake={stake} act={act} />
      <Toaster position="top-center" />
    </Tabs></Tooltip.Provider>
  )
}
