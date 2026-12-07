import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { AddTop, change, HeadBox, FILTER, FilterCell, Market, Note, num, OddsButton, PickBox, SortHead, Title, type Slip } from "@/components/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { edge, key, leagueName, MARKETS, marketName, odds, pct, signedPct, useApi, when, type Leg } from "@/lib/api"
import i18n, { lang } from "@/lib/i18n"

import { clearFilters, isFiltered, setView, useView } from "@/lib/view"

type Sort = "kickoff" | "p" | "ps" | "value" | "change" | "odds"

/** Kurs w dol: STS uwaza typ za bardziej prawdopodobny niz na poczatku. To nie jest ani dobrze, ani zle, wiec bez kolorow. */
function Change({ leg }: { leg: Leg }) {
  const c = change(leg)
  if (c === null) return <span className="text-muted-foreground">{i18n.t("odds.new")}</span>
  if (leg.odds === leg.first) return <span className="text-muted-foreground">{i18n.t("odds.same")}</span>
  return (
    <>
      {c > 0 ? "↑ " : "↓ "}{signedPct(c)}
      <div className="text-sm text-muted-foreground">{i18n.t("odds.from", { odds: odds(leg.first!) })}</div>
    </>
  )
}

const league = (x: Leg) => leagueName(x.league)

type ChoiceProps = { label: string; all: string; value: string; set: (v: string) => void; options: [string, string][]; width: string }

function Choice({ label, all, value, set, options, width }: ChoiceProps) {
  return (
    <Select value={value} onValueChange={set}>
      <SelectTrigger size="sm" aria-label={label} className={`${FILTER} ${width} data-[size=sm]:h-8`}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map(([v, n]) => <SelectItem key={v} value={v}>{n}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function Odds({ slip }: { slip: Slip }) {
  const { t } = useTranslation()
  const { data, error } = useApi<Leg[]>("legs")
  const f = useView("kursy")
  const { desc } = f, sort = f.sort as Sort
  const [shown, setShown] = useState(50)
  const set = (k: keyof typeof f) => (v: string) => setView("kursy", { [k]: v })

  const rows = useMemo(() => {
    const q = f.text.trim().toLowerCase()
    const lo = num(f.lo, 0), hi = num(f.hi, Infinity), p = num(f.p, 0), ps = num(f.ps, -1), value = num(f.value, -Infinity)
    const sign = desc ? -1 : 1
    const by = (x: Leg) => (sort === "change" ? change(x) : x[sort as "p" | "ps" | "value" | "odds"])
    return (data ?? [])
      .filter((x) => (f.league === "all" || x.league === f.league) && (f.market === "all" || x.market === f.market)
        && x.odds >= lo && x.odds <= hi && x.p * 100 >= p && (x.ps ?? -0.01) * 100 >= ps && (x.value - 1) * 100 >= value
        && `${x.name} ${league(x)}`.toLowerCase().includes(q))
      .sort((a, b) =>
        sort === "kickoff" ? sign * a.kickoff.localeCompare(b.kickoff) || a.name.localeCompare(b.name) || b.value - a.value
        // brak prognozy albo historii zawsze na koncu
        : by(a) === null || by(b) === null ? Number(by(a) === null) - Number(by(b) === null)
        : sign * (by(a)! - by(b)!))
  }, [data, f, sort, desc])
  const leagues = useMemo(
    () => [...new Set(data?.map((x) => x.league))].map((l): [string, string] => [l, leagueName(l)]).sort((a, b) => a[1].localeCompare(b[1], lang())),
    [data, t]
  )

  function click(s: Sort) {
    setView("kursy", { sort: s, desc: s === sort ? !desc : s !== "kickoff" }) // najblizsze mecze, ale najwieksze liczby
  }

  const head = { sort, desc, click }
  const small = `${FILTER} ml-auto block w-18 text-right`
  return (
    <section>
      <Title hint={t("odds.hint")}>{t("odds.title")}</Title>
      {error ? <Note error>{error}</Note> : !data ? <Note>{t("odds.loading")}</Note> : !data.length ? (
        <Note>{t("odds.empty")}</Note>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <AddTop legs={rows} slip={slip} />
            <span className="text-muted-foreground">{t("list.shown", { n: Math.min(shown, rows.length), of: rows.length })}</span>
            {isFiltered("kursy") && <Button variant="outline" onClick={() => clearFilters("kursy")}>{t("list.reset")}</Button>}
          </div>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table className="text-base">
              <TableHeader>
                <TableRow className="border-b-0! hover:bg-transparent">
                  <TableHead className="w-8"><span className="sr-only">{t("col.pick")}</span></TableHead>
                  <SortHead id="kickoff" {...head}>{t("col.match")}</SortHead>
                  <TableHead>{t("col.bet")}</TableHead>
                  <SortHead id="p" right {...head}>{t("col.chance")}</SortHead>
                  <SortHead id="ps" right {...head}>ProSoccer</SortHead>
                  <SortHead id="value" right {...head}>{t("col.value")}</SortHead>
                  <SortHead id="change" right {...head}>{t("col.change")}</SortHead>
                  <SortHead id="odds" right {...head}>{t("col.odds")}</SortHead>
                </TableRow>
                <TableRow className="hover:bg-transparent">
                  <FilterCell><HeadBox legs={rows.slice(0, shown)} slip={slip} /></FilterCell>
                  <FilterCell>
                    <div className="flex gap-1">
                      <Input aria-label={t("filter.text")} placeholder={t("filter.text")} value={f.text} onChange={(e) => set("text")(e.target.value)} className={`${FILTER} w-40`} />
                      <Choice label={t("filter.league")} all={t("filter.allLeagues")} value={f.league} set={set("league")} options={leagues} width="w-36" />
                    </div>
                  </FilterCell>
                  <FilterCell>
                    <Choice label={t("filter.market")} all={t("filter.allMarkets")} value={f.market} set={set("market")} options={MARKETS.map((m) => [m, marketName(m)])} width="w-40" />
                  </FilterCell>
                  <FilterCell>
                    <Input aria-label={t("filter.minChance")} placeholder={t("filter.fromPct")} inputMode="decimal" value={f.p} onChange={(e) => set("p")(e.target.value)} className={small} />
                  </FilterCell>
                  <FilterCell>
                    <Input aria-label={t("filter.minProsoccer")} placeholder={t("filter.fromPct")} inputMode="decimal" value={f.ps} onChange={(e) => set("ps")(e.target.value)} className={small} />
                  </FilterCell>
                  <FilterCell>
                    <Input aria-label={t("filter.minValue")} placeholder={t("filter.fromPct")} value={f.value} onChange={(e) => set("value")(e.target.value)} className={small} />
                  </FilterCell>
                  <TableHead />
                  <FilterCell>
                    <div className="flex justify-end gap-1">
                      <Input aria-label={t("filter.oddsFrom")} placeholder={t("filter.from")} inputMode="decimal" value={f.lo} onChange={(e) => set("lo")(e.target.value)} className={`${FILTER} w-13 text-right`} />
                      <Input aria-label={t("filter.oddsTo")} placeholder={t("filter.to")} inputMode="decimal" value={f.hi} onChange={(e) => set("hi")(e.target.value)} className={`${FILTER} w-13 text-right`} />
                    </div>
                  </FilterCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!rows.length && (
                  <TableRow><TableCell colSpan={8} className="p-5 text-muted-foreground">{t("list.none")}</TableCell></TableRow>
                )}
                {rows.slice(0, shown).map((x) => (
                  <TableRow key={key(x)} className={slip.has(key(x)) ? "bg-ticket/25 hover:bg-ticket/35" : ""}>
                    <TableCell><PickBox leg={x} slip={slip} /></TableCell>
                    <TableCell>
                      <div className="font-medium">{x.name}</div>
                      <div className="text-sm text-muted-foreground">{when(x.kickoff)}, {league(x)}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal"><Market {...x} /></TableCell>
                    <TableCell className="text-right">
                      {pct(x.p)}
                      <div className="text-sm text-muted-foreground">{x.src === "rynek" ? t("odds.byMarket") : t("odds.by", { src: x.src })}</div>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">{x.ps === null ? t("none") : pct(x.ps)}</TableCell>
                    <TableCell className={`text-right font-medium ${x.value >= 1 ? "text-good" : ""}`}>{edge(x.value)}</TableCell>
                    <TableCell className="text-right"><Change leg={x} /></TableCell>
                    <TableCell className="text-right"><OddsButton leg={x} slip={slip} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {shown < rows.length && <Button variant="outline" className="mt-3" onClick={() => setShown(shown + 100)}>{t("list.more")}</Button>}
        </>
      )}
    </section>
  )
}
