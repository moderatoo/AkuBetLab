import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { AddTop, FILTER, HeadBox, FilterCell, Market, Note, num, OddsButton, PickBox, SortHead, Title, type Slip } from "@/components/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { edge, key, leagueName, marketName, odds, useApi, when, type InspiracjeRow } from "@/lib/api"

import { clearFilters, isFiltered, setView, useView } from "@/lib/view"

type Sort = "count" | "kickoff" | "value" | "odds"

const price = (x: InspiracjeRow) => x.ours?.odds ?? x.odds
const league = (x: InspiracjeRow) => (x.ours ? leagueName(x.ours.league) : x.league)
const COMPARE: Record<Sort, (a: InspiracjeRow, b: InspiracjeRow) => number> = {
  count: (a, b) => a.count - b.count,
  kickoff: (a, b) => a.kickoff.localeCompare(b.kickoff),
  value: (a, b) => (a.ours?.value ?? 0) - (b.ours?.value ?? 0),
  odds: (a, b) => price(a) - price(b),
}

export function Inspiracje({ slip }: { slip: Slip }) {
  const { t } = useTranslation()
  const f = useView("inspiracje")
  const { desc, min, all } = f, sort = f.sort as Sort
  const { data, error } = useApi<{ total: number; rows: InspiracjeRow[] }>(`inspiracje?min_odds=${min}`)
  const [shown, setShown] = useState(50)
  const set = (k: keyof typeof f) => (v: string) => setView("inspiracje", { [k]: v })

  const markets = useMemo(() => [...new Set(data?.rows.filter((x) => all || x.ours).map((x) => x.market).concat(f.market === "all" ? [] : f.market))].sort(), [data, all, f.market])
  const rows = useMemo(() => {
    const q = f.text.trim().toLowerCase()
    const lo = num(f.lo, 0), hi = num(f.hi, Infinity), count = num(f.count, 0), value = num(f.value, -Infinity)
    const sign = desc ? -1 : 1
    return (data?.rows ?? [])
      .filter((x) => (all || x.ours) && x.count >= count && price(x) >= lo && price(x) <= hi
        && (f.market === "all" || x.market === f.market)
        && `${x.name} ${league(x)}`.toLowerCase().includes(q)
        && (value === -Infinity || (x.ours !== null && (x.ours.value - 1) * 100 >= value)))
      .sort((a, b) => sign * COMPARE[sort](a, b) || b.count - a.count)
  }, [data, f, all, sort, desc])

  function click(s: Sort) {
    setView("inspiracje", { sort: s, desc: s === sort ? !desc : s !== "kickoff" }) // najblizsze mecze, ale najwieksze liczby
  }
  const top = Math.max(1, ...(data?.rows.map((x) => x.count) ?? []))
  const head = { sort, desc, click }
  return (
    <section>
      <Title hint={t("inspiracje.hint")} sources={["inspiracje", "sts", "rynek"]}>{t("inspiracje.title")}</Title>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {t("inspiracje.minOdds")}
          {[2, 100, 1000].map((m) => (
            <Button key={m} variant={m === min ? "default" : "secondary"} aria-pressed={m === min} onClick={() => setView("inspiracje", { min: m })}>{m}</Button>
          ))}
          {data && <span className="text-muted-foreground">{t("inspiracje.total", { n: data.total })}</span>}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={all} onChange={(e) => setView("inspiracje", { all: e.target.checked })} className="size-6 accent-primary" />
          {t("inspiracje.showAll")}
        </label>
      </div>
      {error ? <Note error>{error}</Note> : !data ? <Note>{t("coupons.loading")}</Note> : !data.rows.length ? (
        <Note>{t("inspiracje.empty")}</Note>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <AddTop legs={rows.flatMap((x) => x.ours ?? [])} slip={slip} />
            <span className="text-muted-foreground">{t("list.shown", { n: Math.min(shown, rows.length), of: rows.length })}</span>
            {isFiltered("inspiracje") && <Button variant="outline" onClick={() => clearFilters("inspiracje")}>{t("list.reset")}</Button>}
          </div>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table className="text-base">
              <TableHeader>
                <TableRow className="border-b-0! hover:bg-transparent">
                  <TableHead className="w-8"><span className="sr-only">{t("col.pick")}</span></TableHead>
                  <SortHead id="count" {...head}>{t("inspiracje.count")}</SortHead>
                  <SortHead id="kickoff" {...head}>{t("col.match")}</SortHead>
                  <TableHead>{t("col.bet")}</TableHead>
                  <SortHead id="value" right {...head}>{t("col.value")}</SortHead>
                  <SortHead id="odds" right {...head}>{t("col.odds")}</SortHead>
                </TableRow>
                <TableRow className="hover:bg-transparent">
                  <FilterCell><HeadBox legs={rows.slice(0, shown).flatMap((x) => x.ours ?? [])} slip={slip} /></FilterCell>
                  <FilterCell>
                    <Input aria-label={t("inspiracje.minCount")} placeholder={t("filter.from")} inputMode="numeric" value={f.count} onChange={(e) => set("count")(e.target.value)} className={`${FILTER} w-20`} />
                  </FilterCell>
                  <FilterCell>
                    <Input aria-label={t("filter.text")} placeholder={t("filter.text")} value={f.text} onChange={(e) => set("text")(e.target.value)} className={`${FILTER} w-48`} />
                  </FilterCell>
                  <FilterCell>
                    <Select value={f.market} onValueChange={set("market")}>
                      <SelectTrigger size="sm" aria-label={t("filter.market")} className={`${FILTER} w-44 data-[size=sm]:h-8`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("filter.allMarkets")}</SelectItem>
                        {markets.map((m) => <SelectItem key={m} value={m}>{marketName(m)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FilterCell>
                  <FilterCell>
                    <Input aria-label={t("filter.minValue")} placeholder={t("filter.fromPct")} value={f.value} onChange={(e) => set("value")(e.target.value)} className={`${FILTER} ml-auto block w-18 text-right`} />
                  </FilterCell>
                  <FilterCell>
                    <div className="flex justify-end gap-1">
                      <Input aria-label={t("filter.oddsFrom")} placeholder={t("filter.from")} inputMode="decimal" value={f.lo} onChange={(e) => set("lo")(e.target.value)} className={`${FILTER} w-15 text-right`} />
                      <Input aria-label={t("filter.oddsTo")} placeholder={t("filter.to")} inputMode="decimal" value={f.hi} onChange={(e) => set("hi")(e.target.value)} className={`${FILTER} w-15 text-right`} />
                    </div>
                  </FilterCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!rows.length && (
                  <TableRow><TableCell colSpan={6} className="p-5 text-muted-foreground">{t("list.none")}</TableCell></TableRow>
                )}
                {rows.slice(0, shown).map((x) => {
                  const on = slip.has(key(x))
                  return (
                    <TableRow key={key(x)} className={on ? "bg-ticket/25 hover:bg-ticket/35" : ""}>
                      <TableCell>
                        {x.ours && <PickBox leg={x.ours} slip={slip} />}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="w-7 text-right font-heading text-lg font-bold">{x.count}</span>
                          <span className="h-2.5 rounded-sm bg-primary" style={{ width: `${(x.count / top) * 70}px` }} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{x.name}</div>
                        <div className="text-sm text-muted-foreground">{when(x.kickoff)}, {league(x)}</div>
                      </TableCell>
                      <TableCell className="max-w-80 whitespace-normal"><Market {...x} /></TableCell>
                      <TableCell className={`text-right ${x.ours && x.ours.value >= 1 ? "font-medium text-good" : ""}`}>
                        {x.ours ? edge(x.ours.value) : <span className="text-muted-foreground">{t("none")}</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {x.ours ? <OddsButton leg={x.ours} slip={slip} /> : <span className="pr-4 text-muted-foreground">{odds(x.odds)}</span>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {shown < rows.length && <Button variant="outline" className="mt-3" onClick={() => setShown(shown + 100)}>{t("list.more")}</Button>}
        </>
      )}
    </section>
  )
}
