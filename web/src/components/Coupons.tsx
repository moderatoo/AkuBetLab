import { ArrowDown, ArrowUp, Ban, Check, Clock, ExternalLink, Trash2, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"

import { Market, Note, Title } from "@/components/bits"
import type { Mode } from "@/components/play"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { call, chance, odds, STYLES, useApi, when, zl, type Coupon } from "@/lib/api"
import { clearFilters, isFiltered, setView, useView, type Views } from "@/lib/view"

const STATE = {
  open: { one: "w grze", many: "W grze", color: "bg-foreground text-background", Icon: Clock },
  won: { one: "wygrany", many: "Wygrane", color: "bg-good text-background", Icon: Check },
  lost: { one: "przegrany", many: "Przegrane", color: "bg-destructive text-background", Icon: X },
}
type StateKey = keyof typeof STATE
const stateOf = (k: Coupon): StateKey => (k.won === null ? "open" : k.won ? "won" : "lost")
const styleName = (s: string) => STYLES[s] ?? s

const Tag = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 self-center rounded-sm px-2 py-0.5 text-sm font-medium ${color}`}>{children}</span>
)

function Balance({ mode, all }: { mode: Mode; all: Coupon[] }) {
  const mine = all.filter((k) => k.mode === mode)
  const done = mine.filter((k) => k.won !== null)
  const sum = done.reduce((s, k) => s + (k.paid ?? 0) - k.stake, 0)
  return (
    <p>
      <b className={mode === "online" ? "text-primary" : "text-offline"}>{mode === "online" ? "Online" : "Offline"}:</b> rozliczone {done.length} z {mine.length},
      trafione {done.filter((k) => k.won).length}, bilans{" "}
      <b className={sum > 0 ? "text-good" : sum < 0 ? "text-destructive" : ""}>{sum < 0 ? "−" : ""}{zl(Math.abs(sum))}</b>
    </p>
  )
}

/** Pojawia sie dopiero, gdy mecz powinien byc skonczony, a zrodlo nie podalo wyniku. */
function ScoreForm({ match, name, saved }: { match: string; name: string; saved: () => void }) {
  const [score, setScore] = useState("")
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const m = score.match(/^\s*(\d{1,2})\s*[:-]\s*(\d{1,2})\s*$/)
        if (!m) return void toast.error("Wpisz wynik po 90 minutach, np. 2:1")
        call("results", { match, home: Number(m[1]), away: Number(m[2]) }).then(saved, (err) => toast.error(err.message))
      }}
    >
      <Input value={score} onChange={(e) => setScore(e.target.value)} placeholder="np. 2:1" aria-label={`Wynik po 90 minutach: ${name}`} className="h-7 w-20" />
      <Button size="sm" variant="secondary" type="submit">Zapisz wynik</Button>
    </form>
  )
}

/** Typ z meczu, ktory sie nie odbyl, liczy sie po kursie 1,00. */
function VoidButton({ match, name, on, saved }: { match: string; name: string; on: boolean; saved: () => void }) {
  return (
    <Button size="sm" variant={on ? "ghost" : "secondary"} aria-label={`${on ? "Cofnij: nie odbył się" : "Mecz się nie odbył"}: ${name}`}
      onClick={() => call("void", { match, void: !on }).then(() => {
        toast.success(on ? "Cofnięte, mecz znów czeka na wynik" : `${name}: kurs 1,00 na wszystkich kuponach`)
        saved()
      }, (e) => toast.error(e.message))}>
      {on ? "Cofnij" : "Mecz się nie odbył"}
    </Button>
  )
}

function DeleteCoupon({ id, deleted }: { id: number; deleted: () => void }) {
  const [sure, setSure] = useState(false)
  if (!sure) return <Button size="sm" variant="ghost" onClick={() => setSure(true)}><Trash2 /> Usuń kupon</Button>
  return (
    <span className="flex flex-wrap items-center gap-2">
      Usunąć kupon {id} z historii i bilansu? Tego nie da się cofnąć.
      <Button size="sm" variant="destructive" onClick={() =>
        call(`coupons/${id}`, {}, undefined, "DELETE").then(() => {
          toast.success(`Kupon ${id} usunięty`)
          deleted()
        }, (e) => toast.error(e.message))}>Usuń</Button>
      <Button size="sm" variant="outline" onClick={() => setSure(false)}>Zostaw</Button>
    </span>
  )
}

const over = (kickoff: string) => Date.now() - new Date(kickoff).getTime() > 150 * 60_000

function CouponCard({ k, open, reload }: { k: Coupon; open?: boolean; reload: () => void }) {
  const { one, color, Icon } = STATE[stateOf(k)]
  const known = k.picks.filter((x) => x.hit !== null).length
  return (
    <details open={open} className="rounded-lg border bg-card">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg p-4">
        <b className="font-heading text-lg">Kupon {k.id}</b>
        <span className="flex flex-wrap gap-1.5 self-center">
          {k.mode !== "symulator" && <Tag color={k.mode === "online" ? "bg-primary text-primary-foreground" : "bg-offline text-offline-foreground"}>{k.mode}</Tag>}
          <Tag color="bg-secondary text-secondary-foreground">{styleName(k.style)}</Tag>
          <Tag color={color}><Icon className="size-3.5" aria-hidden />{one}</Tag>
        </span>
        <span>zawarty {when(k.ts)}</span>
        <span>Zdarzeń: {k.picks.length}, kurs {odds(k.odds)}</span>
        {known > 0 && <span>trafione {k.picks.filter((x) => x.hit).length} z {known} rozegranych</span>}
        <span className="text-muted-foreground">szansa {chance(k.p)}</span>
        <span className="ml-auto">{zl(k.stake)} na <b className="font-heading text-lg">{zl(k.win)}</b></span>
      </summary>
      <ul className="divide-y border-t px-4">
        {k.picks.map((x) => (
          <li key={x.match} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            {x.void ? <Ban className="size-4 text-muted-foreground" aria-label="nie odbył się" />
              : x.hit === null ? <Clock className="size-4 text-muted-foreground" aria-label="czeka na wynik" />
              : x.hit ? <Check className="size-4 text-good" aria-label="trafiony" />
              : <X className="size-4 text-destructive" aria-label="nietrafiony" />}
            <span className="font-medium">{x.name}</span>
            <Market {...x} />
            <span className="text-sm text-muted-foreground">{x.void ? "nie odbył się, liczy się kurs 1,00" : x.score ? `wynik ${x.score.replace("-", ":")}` : when(x.kickoff)}</span>
            {x.score === null && !x.void && over(x.kickoff) && <ScoreForm match={x.match} name={x.name} saved={reload} />}
            {(x.void || (x.score === null && over(x.kickoff))) && <VoidButton match={x.match} name={x.name} on={x.void} saved={reload} />}
            <span className="ml-auto flex items-center gap-4">
              {k.mode === "online" && x.score === null && !x.void && new Date(x.kickoff) > new Date() && (
                <a href={`https://www.sts.pl/kursy/x/${encodeURIComponent(x.match)}`} target="_blank" rel="noreferrer"
                  className="flex items-center gap-1 rounded-sm text-sm font-medium text-primary underline underline-offset-2">
                  Otwórz w STS <ExternalLink className="size-3.5" />
                </a>
              )}
              <b className={`font-heading text-lg ${x.void ? "font-normal text-muted-foreground line-through" : ""}`}>{odds(x.odds)}</b>
            </span>
          </li>
        ))}
      </ul>
      {k.mode !== "symulator" && <div className="flex justify-end border-t p-3"><DeleteCoupon id={k.id} deleted={reload} /></div>}
    </details>
  )
}

const last = (k: Coupon) => k.picks.reduce((m, x) => (x.kickoff > m ? x.kickoff : m), "")
const SORTS: Record<string, [string, (a: Coupon, b: Coupon) => number]> = {
  ts: ["data zawarcia", (a, b) => a.ts.localeCompare(b.ts) || a.id - b.id],
  end: ["ostatni mecz", (a, b) => last(a).localeCompare(last(b))],
  stake: ["stawka", (a, b) => a.stake - b.stake],
  win: ["możliwa wygrana", (a, b) => a.win - b.win],
  odds: ["kurs", (a, b) => a.odds - b.odds],
  p: ["szansa", (a, b) => a.p - b.p],
  picks: ["liczba zdarzeń", (a, b) => a.picks.length - b.picks.length],
}

function Pick({ label, value, set, options }: { label: string; value: string; set: (v: string) => void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={set}>
      <SelectTrigger aria-label={label} className="bg-card"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([v, n]) => <SelectItem key={v} value={v}>{n}</SelectItem>)}</SelectContent>
    </Select>
  )
}

/** Podsumowanie kuponow, ktore przeszly przez filtry; bilans liczy tylko rozliczone. */
function Footer({ rows }: { rows: Coupon[] }) {
  const add = (xs: Coupon[], f: (k: Coupon) => number) => xs.reduce((s, k) => s + f(k), 0)
  const done = rows.filter((k) => k.won !== null), open = rows.filter((k) => k.won === null)
  const sum = add(done, (k) => (k.paid ?? 0) - k.stake)
  return (
    <div className="mt-4 flex flex-wrap gap-x-8 gap-y-1 rounded-lg border border-t-4 border-t-primary bg-card p-4">
      <span>Kupony na liście: <b>{rows.length}</b></span>
      <span>Włożone: <b>{zl(add(rows, (k) => k.stake))}</b></span>
      <span>W grze: <b>{open.length}</b>, do wygrania <b>{zl(add(open, (k) => k.win))}</b></span>
      <span>Trafione: <b>{done.filter((k) => k.won).length} z {done.length}</b></span>
      <span>Wróciło: <b>{zl(add(done, (k) => k.paid ?? 0))}</b></span>
      <span>Bilans rozliczonych: <b className={sum > 0 ? "text-good" : sum < 0 ? "text-destructive" : ""}>{sum < 0 ? "−" : ""}{zl(Math.abs(sum))}</b></span>
    </div>
  )
}

/** Lista kuponow z filtrami i sortowaniem; wspolna dla zakladek Kupony i Symulator. */
export function CouponList({ tab, all, opened, reload }: { tab: "kupony" | "symulator"; all: Coupon[]; opened?: number; reload: () => void }) {
  const f = useView(tab)
  const { desc, sort } = f
  const [shown, setShown] = useState(50)
  const set = (x: Partial<Views["kupony"]>) => setView(tab, x)
  const q = f.text.trim().toLowerCase()
  // liczby na przyciskach stanu uwzgledniaja pozostale filtry
  const rest = all.filter((k) => (f.mode === "all" || k.mode === f.mode) && (f.style === "all" || k.style === f.style)
    && (!q || String(k.id) === q || k.picks.some((x) => x.name.toLowerCase().includes(q))))
  const rows = rest.filter((k) => f.state === "all" || stateOf(k) === f.state)
    .sort((a, b) => (desc ? -1 : 1) * SORTS[sort][1](a, b) || b.id - a.id)
  const modes = [...new Set(all.map((k) => k.mode))], styles = [...new Set(all.map((k) => k.style))].sort()
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div role="group" aria-label="Stan kuponu" className="flex flex-wrap gap-1.5">
          {(["all", "open", "won", "lost"] as const).map((s) => (
            <Button key={s} variant={f.state === s ? "default" : "secondary"} aria-pressed={f.state === s} onClick={() => set({ state: s })}>
              {s === "all" ? "Wszystkie" : STATE[s].many} ({s === "all" ? rest.length : rest.filter((k) => stateOf(k) === s).length})
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {modes.length > 1 && <Pick label="Online czy offline" value={f.mode} set={(mode) => set({ mode })} options={[["all", "online i offline"], ["online", "online"], ["offline", "offline"]]} />}
          {styles.length > 1 && <Pick label="Rodzaj kuponu" value={f.style} set={(style) => set({ style })} options={[["all", "wszystkie rodzaje"], ...styles.map((s): [string, string] => [s, styleName(s)])]} />}
          <Input value={f.text} onChange={(e) => set({ text: e.target.value })} aria-label="Drużyna albo numer kuponu" placeholder="drużyna albo numer" className="w-44 bg-card" />
        </div>
        <div className="flex items-center gap-2">
          Sortuj:
          <Pick label="Sortuj według" value={sort} set={(sort) => set({ sort })} options={Object.entries(SORTS).map(([k, [n]]) => [k, n])} />
          <Button variant="outline" onClick={() => set({ desc: !desc })}>{desc ? <ArrowDown /> : <ArrowUp />}{desc ? "malejąco" : "rosnąco"}</Button>
        </div>
        {isFiltered(tab) && <Button variant="outline" onClick={() => clearFilters(tab)}>Wyczyść filtry</Button>}
      </div>
      {!rows.length && <Note>Żaden kupon nie pasuje do filtrów.</Note>}
      <div className="grid grid-cols-1 gap-3">
        {rows.slice(0, shown).map((k) => <CouponCard key={k.id} k={k} open={k.id === opened} reload={reload} />)}
      </div>
      {shown < rows.length && <Button variant="outline" className="mt-3" onClick={() => setShown(shown + 50)}>Pokaż więcej (widać {shown} z {rows.length})</Button>}
      {rows.length > 0 && <Footer rows={rows} />}
    </>
  )
}

export function Coupons({ opened }: { opened?: number }) {
  const { data, error, reload } = useApi<Coupon[]>("coupons")
  const [busy, setBusy] = useState(false)

  async function settle() {
    setBusy(true)
    try {
      const r = await call<{ open: number }>("settle", {})
      toast.success(r.open ? `Rozliczone. W grze zostało: ${r.open}` : "Wszystkie kupony rozliczone")
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <Title hint="Online to kupony, które stawiasz sam w STS. Offline są tylko na papierze. „Odśwież dane” pobiera też wyniki i rozlicza kupony.">Kupony</Title>
      {error ? <Note error>{error}</Note> : !data ? <Note>Wczytuję kupony…</Note> : !data.length ? (
        <Note>Nie ma jeszcze żadnego kuponu. Wybierz propozycję w zakładce AKO i kliknij „Zagraj offline” albo „Zagraj online”.</Note>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-x-8 gap-y-2">
            <Balance mode="online" all={data} />
            <Balance mode="offline" all={data} />
            <Button onClick={settle} disabled={busy}>Rozlicz kupony</Button>
          </div>
          <CouponList tab="kupony" all={data} opened={opened} reload={reload} />
        </>
      )}
    </section>
  )
}
