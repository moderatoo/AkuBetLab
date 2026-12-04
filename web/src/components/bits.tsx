import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { Tooltip } from "radix-ui"
import { useState, type CSSProperties, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TableHead } from "@/components/ui/table"
import { key, odds, tone, when, type Leg } from "@/lib/api"

export type Slip = { has: (k: string) => boolean; toggle: (x: Leg) => void; add: (xs: Leg[]) => void }

export function Market({ market, pick }: { market: string; pick: string }) {
  return (
    <span className="market inline-block rounded-sm px-1.5 py-0.5 text-sm font-medium" style={{ "--tone": tone(market) } as CSSProperties}>
      {market}: <b className="font-semibold">{pick}</b>
    </span>
  )
}

function Age({ ts }: { ts: string | null }) {
  if (!ts) return "Nie wiadomo, z kiedy jest ten kurs."
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000))
  const ago = min < 1 ? "przed chwilą" : min < 60 ? `${min} min temu` : `${Math.floor(min / 60)} h ${min % 60} min temu`
  return (
    <>
      <b>{min < 5 ? "Kurs aktualny" : min < 720 ? "Kurs mógł się już zmienić" : "Kurs za stary"}</b>
      <br />Pobrany z STS: {when(ts)}, {ago}.
      {min >= 5 && <><br />Na żółtym kuponie program sprawdzi go ponownie.</>}
    </>
  )
}

/** Po chwili nad kursem pokazuje, z kiedy on jest. */
export function OddsTip({ ts, children }: { ts: string | null; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={6} collisionPadding={8} className="z-50 max-w-72 rounded-md bg-foreground px-3 py-2 text-sm text-background shadow-lg">
          <Age ts={ts} />
          <Tooltip.Arrow className="fill-foreground" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function OddsButton({ leg, slip }: { leg: Leg; slip: Slip }) {
  const on = slip.has(key(leg))
  return (
    <OddsTip ts={leg.ts}><Button
      variant="secondary"
      aria-pressed={on}
      aria-label={`${on ? "Usuń z kuponu" : "Dodaj do kuponu"}: ${leg.name}, ${leg.market} ${leg.pick}, kurs ${odds(leg.odds)}`}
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

export function Title({ children, hint }: { children: ReactNode; hint: ReactNode }) {
  return (
    <div className="mb-4">
      <h2 className="font-heading text-2xl font-bold">{children}</h2>
      <p className="max-w-[70ch] text-muted-foreground">{hint}</p>
    </div>
  )
}

// --- tabele, z ktorych wybiera sie typy (Kursy i Strefa) ---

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

export function PickBox({ leg, slip }: { leg: Leg; slip: Slip }) {
  return (
    <input type="checkbox" checked={slip.has(key(leg))} onChange={() => slip.toggle(leg)}
      aria-label={`${leg.name}, ${leg.market} ${leg.pick}`} className="block size-5 accent-primary" />
  )
}

/** Dodaje do kuponu pierwsze N typow z listy, po jednym z meczu. */
export function AddTop({ legs, slip }: { legs: Leg[]; slip: Slip }) {
  const [take, setTake] = useState("8")
  const ok = /^([1-9]|[1-4]\d|50)$/.test(take.trim()) // API przyjmuje do 50 typow
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const one = new Map<string, Leg>()
        for (const x of legs) if (!one.has(x.match)) one.set(x.match, x)
        slip.add([...one.values()].slice(0, Number(take)))
      }}
    >
      <Button type="submit" disabled={!ok || !legs.length}>Dodaj pierwsze</Button>
      <Input aria-label="Ile typów dodać z listy" inputMode="numeric" maxLength={2} value={take} aria-invalid={!ok}
        onChange={(e) => setTake(e.target.value)} onFocus={(e) => e.target.select()} className="h-8 w-12 bg-card text-center font-bold" />
      z listy
    </form>
  )
}
