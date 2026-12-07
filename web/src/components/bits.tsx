import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { Tooltip } from "radix-ui"
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TableHead } from "@/components/ui/table"
import { key, marketName, odds, pickName, tone, useApi, when, type Leg } from "@/lib/api"
import i18n from "@/lib/i18n"

/** Rynek i typ czytelnie, np. do etykiet dla czytnika ekranu. */
export const legText = (x: Pick<Leg, "market" | "pick">) => `${marketName(x.market)}: ${pickName(x.pick)}`

export type Slip = { has: (k: string) => boolean; toggle: (x: Leg) => void; add: (xs: Leg[]) => void; remove: (xs: Leg[]) => void; taken: (match: string) => boolean }

export function Market({ market, pick }: { market: string; pick: string }) {
  return (
    <span className="market inline-block rounded-sm px-1.5 py-0.5 text-sm font-medium" style={{ "--tone": tone(market) } as CSSProperties}>
      {marketName(market)}: <b className="font-semibold">{pickName(pick)}</b>
    </span>
  )
}

function Age({ ts }: { ts: string | null }) {
  const t = i18n.t
  if (!ts) return t("age.unknown")
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000))
  const ago = min < 1 ? t("age.now") : min < 60 ? t("age.min", { m: min }) : t("age.hmin", { h: Math.floor(min / 60), m: min % 60 })
  return (
    <>
      <b>{min < 5 ? t("age.fresh") : min < 720 ? t("age.maybe") : t("age.old")}</b>
      <br />{t("age.from", { when: when(ts), ago })}
      {min >= 5 && <><br />{t("age.recheck")}</>}
    </>
  )
}

/** O ile procent kurs zmienil sie od pierwszego, ktory zapisal program; null, gdy nie ma z czym porownac. */
export const change = (x: Leg) => (x.first ? (x.odds / x.first - 1) * 100 : null)

const SHOWN = 6

function History({ leg }: { leg: Leg }) {
  const { t } = useTranslation()
  const { data } = useApi<{ ts: string; odds: number }[]>(`history?${new URLSearchParams({ match: leg.match, market: leg.market, pick: leg.pick })}`)
  if (!data || data.length < 2) return null
  return (
    <div className="mt-2 border-t border-background/30 pt-2">
      <b>{t("history.title")}</b>
      {data.length > SHOWN && <div>{t("history.earlier", { n: data.length - SHOWN })}</div>}
      <table><tbody>
        {data.slice(-SHOWN).map((h) => <tr key={h.ts}><td className="pr-4">{when(h.ts)}</td><td className="text-right font-bold">{odds(h.odds)}</td></tr>)}
      </tbody></table>
    </div>
  )
}

/** Po chwili nad kursem pokazuje, z kiedy on jest i jak sie zmienial. */
export function OddsTip({ leg, children }: { leg: Leg; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={6} collisionPadding={8} className="z-50 max-w-72 rounded-md bg-foreground px-3 py-2 text-sm text-background shadow-lg">
          <Age ts={leg.ts ?? null} />
          <History leg={leg} />
          <Tooltip.Arrow className="fill-foreground" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function OddsButton({ leg, slip }: { leg: Leg; slip: Slip }) {
  const on = slip.has(key(leg))
  return (
    <OddsTip leg={leg}><Button
      variant="secondary"
      aria-pressed={on}
      aria-label={i18n.t(on ? "slip.removeLabel" : "slip.addLabel", { name: leg.name, leg: legText(leg), odds: odds(leg.odds) })}
      onClick={() => slip.toggle(leg)}
      className="w-16 font-heading text-base font-bold aria-pressed:bg-ticket aria-pressed:text-ink"
    >
      {odds(leg.odds)}
    </Button></OddsTip>
  )
}

export function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <p role={error ? "alert" : undefined} className={`rounded-lg border bg-card p-5 ${error ? "border-destructive text-destructive" : "text-muted-foreground"}`}>
      {children}
    </p>
  )
}

export function Title({ children, hint, sources }: { children: ReactNode; hint: ReactNode; sources?: (keyof typeof SOURCES)[] }) {
  return (
    <div className="mb-4">
      <h2 className="font-heading text-2xl font-bold">{children}</h2>
      <p className="max-w-[120ch] text-muted-foreground">{hint}</p>
      {sources && <Sources ids={sources} />}
    </div>
  )
}

const SOURCES = {
  sts: ["STS", "https://www.sts.pl"],
  inspiracje: ["Inspiracje STS", "https://www.sts.pl/strefa-inspiracji/lobby"],
  rynek: ["football-data.co.uk", "https://www.football-data.co.uk/"],
  prosoccer: ["ProSoccer", "https://www.prosoccer.gr/en/football/predictions/"],
  zulubet: ["Zulubet", "https://www.zulubet.com/"],
} as const

/** Skad pochodza dane na tej zakladce: nazwa z linkiem i to, na co wplywa. */
function Sources({ ids }: { ids: (keyof typeof SOURCES)[] }) {
  const { t } = useTranslation()
  return (
    <p className="mt-1 max-w-[120ch] text-sm text-muted-foreground">
      <b className="font-semibold">{t("sources.label")}:</b>{" "}
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && "; "}
          <a href={SOURCES[id][1]} target="_blank" rel="noreferrer" className="rounded-sm text-primary underline underline-offset-2">{SOURCES[id][0]}</a>{" "}
          ({t(`sources.${id}`)})
        </span>
      ))}
    </p>
  )
}

// --- tabele, z ktorych wybiera sie typy (Kursy i Inspiracje) ---

/** Puste albo blednie wpisane pole nie filtruje. */
export const num = (s: string, empty: number) => {
  const n = Number(s.replace(",", ".").replace("−", "-"))
  return s.trim() === "" || Number.isNaN(n) ? empty : n
}

export const FILTER = "h-8 bg-background font-normal"
export const FilterCell = ({ children }: { children: ReactNode }) => <TableHead className="h-auto pt-1 pb-3">{children}</TableHead>

type HeadProps<S> = { id: S; sort: S; desc: boolean; click: (s: S) => void; right?: boolean; children: ReactNode }

export function SortHead<S extends string>({ id, sort, desc, click, right, children }: HeadProps<S>) {
  const on = id === sort
  const Icon = on ? (desc ? ArrowDown : ArrowUp) : ArrowUpDown
  return (
    <TableHead aria-sort={on ? (desc ? "descending" : "ascending") : "none"} className={right ? "text-right" : ""}>
      <button onClick={() => click(id)} className={`inline-flex items-center gap-1 rounded-sm py-1 hover:text-primary ${on ? "font-semibold text-primary" : ""}`}>
        {children} <Icon className={`size-4 ${on ? "" : "opacity-50"}`} />
      </button>
    </TableHead>
  )
}

/** Szary kwadrat: z tego meczu jest juz inny typ na kuponie (klikniecie go zastapi). */
export function PickBox({ leg, slip }: { leg: Leg; slip: Slip }) {
  const { t } = useTranslation()
  const on = slip.has(key(leg)), other = !on && slip.taken(leg.match)
  return (
    <input type="checkbox" checked={on} onChange={() => slip.toggle(leg)} title={other ? t("addTop.other") : undefined}
      aria-label={`${leg.name}, ${legText(leg)}${other ? `. ${t("addTop.other")}` : ""}`}
      className={`block size-6 accent-primary ${other ? "opacity-40" : ""}`} />
  )
}

/** Pierwsze n typow z listy, po jednym z meczu (na kuponie moze byc tylko jeden typ z meczu). */
const firstPerMatch = (legs: Leg[], n: number) => {
  const one = new Map<string, Leg>()
  for (const x of legs) if (one.size < n && !one.has(x.match)) one.set(x.match, x)
  return [...one.values()]
}

/** Pole w naglowku: zaznacza widoczne typy (do 50, po jednym z meczu) albo zdejmuje je z kuponu. */
export function HeadBox({ legs, slip }: { legs: Leg[]; slip: Slip }) {
  const { t } = useTranslation()
  const box = useRef<HTMLInputElement>(null)
  const take = firstPerMatch(legs, 50) // API przyjmuje do 50 typow
  const all = take.length > 0 && take.every((x) => slip.has(key(x)))
  const some = legs.some((x) => slip.has(key(x)))
  useEffect(() => { if (box.current) box.current.indeterminate = some && !all })
  return (
    <input ref={box} type="checkbox" checked={all} disabled={!legs.length} aria-label={all || some ? t("addTop.none") : t("addTop.all")}
      title={all || some ? t("addTop.none") : t("addTop.all")}
      onChange={() => (all || some ? slip.remove(legs) : slip.add(take))} className="block size-6 accent-primary" />
  )
}

/** Dodaje do kuponu pierwsze N typow z listy, po jednym z meczu. */
export function AddTop({ legs, slip }: { legs: Leg[]; slip: Slip }) {
  const { t } = useTranslation()
  const [take, setTake] = useState("8")
  const ok = /^([1-9]|[1-4]\d|50)$/.test(take.trim()) // API przyjmuje do 50 typow
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        slip.add(firstPerMatch(legs, Number(take)))
      }}
    >
      <Button type="submit" disabled={!ok || !legs.length}>{t("addTop.button")}</Button>
      <Input aria-label={t("addTop.label")} inputMode="numeric" maxLength={2} value={take} aria-invalid={!ok}
        onChange={(e) => setTake(e.target.value)} onFocus={(e) => e.target.select()} className="h-8 w-12 bg-card text-center font-bold" />
      {t("addTop.suffix")}
    </form>
  )
}
