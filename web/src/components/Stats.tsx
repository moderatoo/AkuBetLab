import type { ReactNode } from "react"

import { Note, Title } from "@/components/bits"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { pct, useApi, zl } from "@/lib/api"

type Group = {
  mode: string; kind: string; count: number; staked: number; open: number; open_stake: number; open_win: number
  settled: number; won: number; won_expected: number; settled_stake: number; paid: number; near: number
}
type Row = { name: string; count: number; done: number; hit: number; expected: number }
type Source = { name: string; count: number; same: number; done: number; hit: number; sts: number }
type Data = {
  collected: Record<"runs" | "matches" | "odds" | "market" | "prosoccer" | "zulubet" | "statarea" | "strefa" | "strefa_legs" | "scores" | "mb", number> & { since: string | null }
  coupons: Group[]
  picks: { all: Row; votes: Row[]; markets: Row[] }
  sources: Source[]
}

const KINDS: Record<string, string> = { recznie: "dobrane ręcznie", propozycja: "z propozycji AKO", automat: "automat" }
const MODES: Record<string, string> = { online: "Online", offline: "Offline", symulator: "Symulator" }
const n = (x: number) => x.toLocaleString("pl-PL", { maximumFractionDigits: 1 })
const none = <span className="text-muted-foreground">brak</span>
const share = (a: number, b: number) => (b ? <><b>{pct(a / b)}</b> <span className="text-muted-foreground">({n(a)} z {b})</span></> : none)
const Money = ({ x }: { x: number }) => (
  <b className={x > 0.004 ? "text-good" : x < -0.004 ? "text-destructive" : ""}>{x > 0.004 ? "+" : x < -0.004 ? "−" : ""}{zl(Math.abs(x))}</b>
)

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="font-heading text-xl font-bold">{title}</h3>
      {hint && <p className="max-w-[80ch] text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Grid({ head, rows }: { head: string[]; rows: { key: string; cells: ReactNode[]; sum?: boolean }[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <Table className="text-base">
        <TableHeader><TableRow className="hover:bg-transparent">{head.map((h, i) => <TableHead key={h} className={i ? "text-right" : ""}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key} className={r.sum ? "bg-muted/60 font-semibold" : ""}>
              {r.cells.map((c, i) => <TableCell key={i} className={i ? "text-right" : "font-medium"}>{c}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function total(gs: Group[]) {
  const s = { ...gs[0] }
  for (const g of gs.slice(1)) for (const k of Object.keys(g) as (keyof Group)[]) if (typeof g[k] === "number") (s[k] as number) += g[k] as number
  return s
}

function CouponMoney({ groups }: { groups: Group[] }) {
  const line = (key: string, name: string, g: Group, sum = false) => ({
    key, sum,
    cells: [name, g.count, zl(g.staked), g.open ? `${g.open} za ${zl(g.open_stake)}` : 0, g.settled ? `${g.won} z ${g.settled}` : none,
      g.settled ? n(g.won_expected) : none, g.settled ? zl(g.paid) : none, g.settled ? <Money x={g.paid - g.settled_stake} /> : none,
      g.settled ? pct(g.paid / g.settled_stake) : none],
  })
  const rows = groups.map((g) => line(g.mode + g.kind, `${MODES[g.mode]}, ${KINDS[g.kind]}`, g))
  const paper = groups.filter((g) => g.mode !== "online"), real = groups.filter((g) => g.mode === "online")
  if (real.length > 1) rows.push(line("real", "Razem online", total(real), true))
  if (paper.length > 1) rows.push(line("paper", "Razem na papierze", total(paper), true))
  const all = total(groups)
  return (
    <>
      <Grid head={["Kupony", "Zagrane", "Włożone", "W grze", "Trafione", "Oczekiwane", "Wróciło", "Bilans", "Zwrot"]} rows={rows} />
      <p className="mt-2 max-w-[80ch] text-muted-foreground">
        Kupony w grze mogą jeszcze dać najwyżej {zl(all.open_win)}. Przegrane o jeden typ: {all.near}.
      </p>
    </>
  )
}

const rowsOf = (xs: Row[], all: number) => xs.map((r) => ({
  key: r.name, cells: [r.name, r.count, all ? pct(r.count / all) : none, share(r.hit, r.done), r.done ? pct(r.expected / r.done) : none],
}))

export function Stats() {
  const { data: d, error } = useApi<Data>("stats")
  const c = d?.collected
  return (
    <section>
      <Title hint="Przy małej liczbie wyników procenty niewiele znaczą. Wnioski wyciągaj dopiero po co najmniej 100 rozegranych typach.">Statystyki</Title>
      {error ? <Note error>{error}</Note> : !d || !c ? <Note>Liczę statystyki…</Note> : (
        <div className="grid grid-cols-1 gap-9">
          <Part title="Kupony i pieniądze" hint="Online to prawdziwe pieniądze. Offline i symulator pokazują, ile wyszłoby na papierze. Bilans i zwrot liczą tylko rozliczone kupony, po podatku.">
            {d.coupons.length ? <CouponMoney groups={d.coupons} /> : <Note>Nie ma jeszcze żadnego kuponu.</Note>}
          </Part>
          <Part title="Trafność źródeł" hint="Porównujemy, kogo źródło uważa za faworyta meczu (1, X albo 2), z faworytem według kursów STS, na tych samych meczach. Źródło coś wnosi dopiero wtedy, gdy trafia częściej niż kursy.">
            <Grid head={["Źródło", "Mecze", "Zgodne z kursami", "Trafia źródło", "Trafiają kursy"]}
              rows={d.sources.map((s) => ({ key: s.name, cells: [s.name, s.count, share(s.same, s.count), share(s.hit, s.done), share(s.sts, s.done)] }))} />
          </Part>
          {d.picks.all.count > 0 && (
            <div className="grid grid-cols-1 gap-9 2xl:grid-cols-2">
              <Part title="Nasze typy a poparcie źródeł" hint="Typy ze wszystkich kuponów, każdy liczony raz. Jeden typ może mieć poparcie kilku źródeł.">
                <Grid head={["Poparcie", "Typy", "Udział", "Trafione", "Oczekiwane"]} rows={[...rowsOf(d.picks.votes, d.picks.all.count), { ...rowsOf([d.picks.all], d.picks.all.count)[0], sum: true }]} />
              </Part>
              <Part title="Nasze typy według rynku" hint="„Oczekiwane” to średnia szansa wyliczona z kursów. Trafione powinny być blisko niej.">
                <Grid head={["Rynek", "Typy", "Udział", "Trafione", "Oczekiwane"]} rows={rowsOf(d.picks.markets, d.picks.all.count)} />
              </Part>
            </div>
          )}
          <Part title="Zebrane dane" hint={c.since ? `Od ${new Date(c.since).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" })}.` : undefined}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border bg-card p-5 sm:grid-cols-3 lg:grid-cols-4">
              {([["Pobrania kursów", c.runs], ["Mecze", c.matches], ["Kursy STS", c.odds], ["Zapisy kursów rynkowych", c.market], ["Mecze z wynikiem", c.scores],
                ["Prognozy ProSoccer", c.prosoccer], ["Prognozy Zulubet", c.zulubet], ["Prognozy Statarea", c.statarea], ["Kupony ze Strefy", c.strefa],
                ["Typy z tych kuponów", c.strefa_legs], ["Rozmiar bazy w MB", c.mb]] as [string, number][]).map(([k, v]) => (
                <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="font-heading text-2xl font-bold">{n(v)}</dd></div>
              ))}
            </dl>
          </Part>
        </div>
      )}
    </section>
  )
}
