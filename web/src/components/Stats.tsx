import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Note, Title } from "@/components/bits"
import { Card, Legend, scale } from "@/components/Simulator"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { date, marketName, num1, pct, sourceName, useApi, zl, type Strategy } from "@/lib/api"
import i18n from "@/lib/i18n"

type Group = {
  mode: string; kind: string; count: number; staked: number; open: number; open_stake: number; open_win: number
  settled: number; won: number; won_expected: number; settled_stake: number; paid: number; near: number
}
type Row = { name: string; count: number; done: number; hit: number; expected: number }
type Source = { name: string; count: number; same: number; done: number; hit: number; sts: number }
type Data = {
  collected: Record<"runs" | "matches" | "odds" | "market" | "prosoccer" | "zulubet" | "statarea" | "inspiracje" | "inspiracje_legs" | "scores" | "mb", number> & { since: string | null }
  coupons: Group[]
  picks: { all: Row; votes: Row[]; markets: Row[] }
  sources: Source[]
}

const n = num1
const None = () => <span className="text-muted-foreground">{i18n.t("none")}</span>
const none = <None />
const share = (a: number, b: number) => (b ? <><b>{pct(a / b)}</b> <span className="text-muted-foreground">({i18n.t("coupons.of", { n: n(a), of: b })})</span></> : none)
const Money = ({ x }: { x: number }) => (
  <b className={x > 0.004 ? "text-good" : x < -0.004 ? "text-destructive" : ""}>{x > 0.004 ? "+" : x < -0.004 ? "−" : ""}{zl(Math.abs(x))}</b>
)

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="font-heading text-xl font-bold">{title}</h3>
      {hint && <p className="max-w-[120ch] text-muted-foreground">{hint}</p>}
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
  const t = i18n.t
  const line = (key: string, name: string, g: Group, sum = false) => ({
    key, sum,
    cells: [name, g.count, zl(g.staked), g.open ? t("stats.openFor", { n: g.open, stake: zl(g.open_stake) }) : 0, g.settled ? t("coupons.of", { n: g.won, of: g.settled }) : none,
      g.settled ? n(g.won_expected) : none, g.settled ? zl(g.paid) : none, g.settled ? <Money x={g.paid - g.settled_stake} /> : none,
      g.settled ? pct(g.paid / g.settled_stake) : none],
  })
  const rows = groups.map((g) => line(g.mode + g.kind, `${t(`stats.mode.${g.mode as "online"}`)}, ${t(`stats.kind.${g.kind as "recznie"}`)}`, g))
  const paper = groups.filter((g) => g.mode !== "online"), real = groups.filter((g) => g.mode === "online")
  if (real.length > 1) rows.push(line("real", t("stats.realTotal"), total(real), true))
  if (paper.length > 1) rows.push(line("paper", t("stats.paperTotal"), total(paper), true))
  const all = total(groups)
  return (
    <>
      <Grid head={(["coupons", "played", "staked", "open", "won", "expected", "paid", "balance", "return"] as const).map((k) => t(`stats.col.${k}`))} rows={rows} />
      <p className="mt-2 max-w-[120ch] text-muted-foreground">
        {t("stats.openWin", { win: zl(all.open_win), near: all.near })}
      </p>
    </>
  )
}

const rowsOf = (xs: Row[], all: number, name = sourceName) => xs.map((r) => ({
  key: r.name, cells: [name(r.name), r.count, all ? pct(r.count / all) : none, share(r.hit, r.done), r.done ? pct(r.expected / r.done) : none],
}))

export function Stats() {
  const { t } = useTranslation()
  const { data: d, error } = useApi<Data>("stats")
  const c = d?.collected
  const mine = useApi<Strategy[]>("simulator?mine=true")
  const [show, setShow] = useState("razem")
  const chart = mine.data?.find((s) => s.style === show) ?? mine.data?.[0]
  const { lo, hi } = scale(chart && [chart])
  return (
    <section>
      <Title hint={t("stats.hint")}>{t("tab.statystyki")}</Title>
      {error ? <Note error>{error}</Note> : !d || !c ? <Note>{t("stats.loading")}</Note> : (
        <div className="grid grid-cols-1 gap-9">
          <Part title={t("stats.money")} hint={t("stats.moneyHint")}>
            {d.coupons.length ? <CouponMoney groups={d.coupons} /> : <Note>{t("stats.noCoupons")}</Note>}
          </Part>
          {!!mine.data?.length && (
            <Part title={t("stats.chart")} hint={t("stats.chartHint")}>
              <div className="mb-3 inline-flex rounded-lg border bg-card p-1" role="group" aria-label={t("stats.which")}>
                {mine.data.map((s) => (
                  <button key={s.style} type="button" aria-pressed={chart === s} onClick={() => setShow(s.style)}
                    className={`rounded-md px-3 py-1 font-medium ${chart === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                    {t(`stats.show.${s.style as "razem"}`)}
                  </button>
                ))}
              </div>
              <Legend />
              {chart && <div className="max-w-xl"><Card s={chart} lo={lo} hi={hi} /></div>}
            </Part>
          )}
          <Part title={t("stats.sources")} hint={t("stats.sourcesHint")}>
            <Grid head={(["source", "matches", "agree", "sourceHits", "oddsHit"] as const).map((k) => t(`stats.col.${k}`))}
              rows={d.sources.map((s) => ({ key: s.name, cells: [sourceName(s.name), s.count, share(s.same, s.count), share(s.hit, s.done), share(s.sts, s.done)] }))} />
          </Part>
          {d.picks.all.count > 0 && (
            <div className="grid grid-cols-1 gap-9 2xl:grid-cols-2">
              <Part title={t("stats.votes")} hint={t("stats.votesHint")}>
                <Grid head={(["support", "picks", "share", "won", "expected"] as const).map((k) => t(`stats.col.${k}`))} rows={[...rowsOf(d.picks.votes, d.picks.all.count), { ...rowsOf([d.picks.all], d.picks.all.count)[0], sum: true }]} />
              </Part>
              <Part title={t("stats.markets")} hint={t("stats.marketsHint")}>
                <Grid head={(["market", "picks", "share", "won", "expected"] as const).map((k) => t(`stats.col.${k}`))} rows={rowsOf(d.picks.markets, d.picks.all.count, marketName)} />
              </Part>
            </div>
          )}
          <Part title={t("stats.data")} hint={c.since ? t("stats.since", { date: date(c.since) }) : undefined}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border bg-card p-5 sm:grid-cols-3 lg:grid-cols-4">
              {(["runs", "matches", "odds", "market", "scores", "prosoccer", "zulubet", "statarea", "inspiracje", "inspiracje_legs", "mb"] as const).map((k) => [k, c[k]] as const).map(([k, v]) => (
                <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-sm text-muted-foreground">{t(`stats.collected.${k}`)}</dt><dd className="font-heading text-2xl font-bold">{n(v)}</dd></div>
              ))}
            </dl>
          </Part>
        </div>
      )}
    </section>
  )
}
