import { ArrowDown, ArrowUp, Ban, Check, Clock, ExternalLink, Trash2, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Market, Note, Title } from "@/components/bits"
import type { Mode } from "@/components/play"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { call, chance, odds, styleName, useApi, when, zl, type Coupon } from "@/lib/api"
import i18n from "@/lib/i18n"
import { clearFilters, isFiltered, setView, useView, type Views } from "@/lib/view"

const STATE = {
  open: { color: "bg-foreground text-background", Icon: Clock },
  won: { color: "bg-good text-background", Icon: Check },
  lost: { color: "bg-destructive text-background", Icon: X },
}
type StateKey = keyof typeof STATE
const stateOf = (k: Coupon): StateKey => (k.won === null ? "open" : k.won ? "won" : "lost")

const Tag = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 self-center rounded-sm px-2 py-0.5 text-sm font-medium ${color}`}>{children}</span>
)

function Balance({ mode, all }: { mode: Mode; all: Coupon[] }) {
  const mine = all.filter((k) => k.mode === mode)
  const done = mine.filter((k) => k.won !== null)
  const sum = done.reduce((s, k) => s + (k.paid ?? 0) - k.stake, 0)
  const t = i18n.t
  return (
    <p>
      <b className={mode === "online" ? "text-primary" : "text-offline"}>{mode === "online" ? "Online" : "Offline"}:</b>{" "}
      {t("coupons.balanceLine", { done: done.length, all: mine.length, won: done.filter((k) => k.won).length })}{" "}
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
        if (!m) return void toast.error(i18n.t("coupons.scoreHint"))
        call("results", { match, home: Number(m[1]), away: Number(m[2]) }).then(saved, (err) => toast.error(err.message))
      }}
    >
      <Input value={score} onChange={(e) => setScore(e.target.value)} placeholder={i18n.t("coupons.scorePlaceholder")} aria-label={i18n.t("coupons.scoreLabel", { name })} className="h-7 w-20" />
      <Button size="sm" variant="secondary" type="submit">{i18n.t("coupons.saveScore")}</Button>
    </form>
  )
}

/** Typ z meczu, ktory sie nie odbyl, liczy sie po kursie 1,00. */
function VoidButton({ match, name, on, saved }: { match: string; name: string; on: boolean; saved: () => void }) {
  return (
    <Button size="sm" variant={on ? "ghost" : "secondary"} aria-label={`${i18n.t(on ? "coupons.unvoidLabel" : "coupons.void")}: ${name}`}
      onClick={() => call("void", { match, void: !on }).then(() => {
        toast.success(on ? i18n.t("coupons.unvoided") : i18n.t("coupons.voided", { name, odds: odds(1) }))
        saved()
      }, (e) => toast.error(e.message))}>
      {on ? i18n.t("act.undo") : i18n.t("coupons.void")}
    </Button>
  )
}

function DeleteCoupon({ id, deleted }: { id: number; deleted: () => void }) {
  const { t } = useTranslation()
  const [sure, setSure] = useState(false)
  if (!sure) return <Button size="sm" variant="ghost" onClick={() => setSure(true)}><Trash2 /> {t("coupons.delete")}</Button>
  return (
    <span className="flex flex-wrap items-center gap-2">
      {t("coupons.deleteAsk", { id })}
      <Button size="sm" variant="destructive" onClick={() =>
        call(`coupons/${id}`, {}, undefined, "DELETE").then(() => {
          toast.success(t("coupons.deleted", { id }))
          deleted()
        }, (e) => toast.error(e.message))}>{t("coupons.deleteYes")}</Button>
      <Button size="sm" variant="outline" onClick={() => setSure(false)}>{t("coupons.keep")}</Button>
    </span>
  )
}

const over = (kickoff: string) => Date.now() - new Date(kickoff).getTime() > 150 * 60_000

function CouponCard({ k, open, reload }: { k: Coupon; open?: boolean; reload: () => void }) {
  const { t } = useTranslation()
  const { color, Icon } = STATE[stateOf(k)]
  const known = k.picks.filter((x) => x.hit !== null).length
  return (
    <details open={open} className="rounded-lg border bg-card">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg p-4">
        <b className="font-heading text-lg">{t("coupons.title", { id: k.id })}</b>
        <span className="flex flex-wrap gap-1.5 self-center">
          {k.mode !== "symulator" && <Tag color={k.mode === "online" ? "bg-primary text-primary-foreground" : "bg-offline text-offline-foreground"}>{k.mode}</Tag>}
          <Tag color="bg-secondary text-secondary-foreground">{styleName(k.style)}</Tag>
          <Tag color={color}><Icon className="size-3.5" aria-hidden />{t(`coupons.state.${stateOf(k)}`)}</Tag>
        </span>
        <span>{t("coupons.placed", { when: when(k.ts) })}</span>
        <span>{t("coupons.picks", { n: k.picks.length, odds: odds(k.odds) })}</span>
        {known > 0 && <span>{t("coupons.hits", { n: k.picks.filter((x) => x.hit).length, of: known })}</span>}
        <span className="text-muted-foreground">{t("coupons.chance", { chance: chance(k.p) })}</span>
        <span className="ml-auto">{zl(k.stake)} {t("coupons.to")} <b className="font-heading text-lg">{zl(k.win)}</b></span>
      </summary>
      <ul className="divide-y border-t px-4">
        {k.picks.map((x) => (
          <li key={x.match} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            {x.void ? <Ban className="size-4 text-muted-foreground" aria-label={t("coupons.leg.void")} />
              : x.hit === null ? <Clock className="size-4 text-muted-foreground" aria-label={t("coupons.leg.waiting")} />
              : x.hit ? <Check className="size-4 text-good" aria-label={t("coupons.leg.hit")} />
              : <X className="size-4 text-destructive" aria-label={t("coupons.leg.miss")} />}
            <span className="font-medium">{x.name}</span>
            <Market {...x} />
            <span className="text-sm text-muted-foreground">{x.void ? t("coupons.leg.voidNote", { odds: odds(1) }) : x.score ? t("coupons.leg.score", { score: x.score.replace("-", ":") }) : when(x.kickoff)}</span>
            {x.score === null && !x.void && over(x.kickoff) && <ScoreForm match={x.match} name={x.name} saved={reload} />}
            {(x.void || (x.score === null && over(x.kickoff))) && <VoidButton match={x.match} name={x.name} on={x.void} saved={reload} />}
            <span className="ml-auto flex items-center gap-4">
              {k.mode === "online" && x.score === null && !x.void && new Date(x.kickoff) > new Date() && (
                <a href={`https://www.sts.pl/kursy/x/${encodeURIComponent(x.match)}`} target="_blank" rel="noreferrer"
                  className="flex items-center gap-1 rounded-sm text-sm font-medium text-primary underline underline-offset-2">
                  {t("coupons.openSts")} <ExternalLink className="size-3.5" />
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
const SORTS: Record<string, (a: Coupon, b: Coupon) => number> = {
  ts: (a, b) => a.ts.localeCompare(b.ts) || a.id - b.id,
  end: (a, b) => last(a).localeCompare(last(b)),
  stake: (a, b) => a.stake - b.stake,
  win: (a, b) => a.win - b.win,
  odds: (a, b) => a.odds - b.odds,
  p: (a, b) => a.p - b.p,
  picks: (a, b) => a.picks.length - b.picks.length,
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
  const t = i18n.t
  return (
    <div className="mt-4 flex flex-wrap gap-x-8 gap-y-1 rounded-lg border border-t-4 border-t-primary bg-card p-4">
      <span>{t("coupons.sum.count")}: <b>{rows.length}</b></span>
      <span>{t("coupons.sum.staked")}: <b>{zl(add(rows, (k) => k.stake))}</b></span>
      <span>{t("coupons.sum.open")}: <b>{open.length}</b>, {t("coupons.sum.toWin")} <b>{zl(add(open, (k) => k.win))}</b></span>
      <span>{t("coupons.sum.won")}: <b>{t("coupons.of", { n: done.filter((k) => k.won).length, of: done.length })}</b></span>
      <span>{t("coupons.sum.paid")}: <b>{zl(add(done, (k) => k.paid ?? 0))}</b></span>
      <span>{t("coupons.sum.balance")}: <b className={sum > 0 ? "text-good" : sum < 0 ? "text-destructive" : ""}>{sum < 0 ? "−" : ""}{zl(Math.abs(sum))}</b></span>
    </div>
  )
}

/** Lista kuponow z filtrami i sortowaniem; wspolna dla zakladek Kupony i Symulator. */
export function CouponList({ tab, all, opened, reload }: { tab: "kupony" | "symulator"; all: Coupon[]; opened?: number; reload: () => void }) {
  const { t } = useTranslation()
  const f = useView(tab)
  const { desc, sort } = f
  const [shown, setShown] = useState(50)
  const set = (x: Partial<Views["kupony"]>) => setView(tab, x)
  const q = f.text.trim().toLowerCase()
  // liczby na przyciskach stanu uwzgledniaja pozostale filtry
  const rest = all.filter((k) => (f.mode === "all" || k.mode === f.mode) && (f.style === "all" || k.style === f.style)
    && (!q || String(k.id) === q || k.picks.some((x) => x.name.toLowerCase().includes(q))))
  const rows = rest.filter((k) => f.state === "all" || stateOf(k) === f.state)
    .sort((a, b) => (desc ? -1 : 1) * SORTS[sort](a, b) || b.id - a.id)
  const modes = [...new Set(all.map((k) => k.mode))], styles = [...new Set(all.map((k) => k.style))].sort()
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div role="group" aria-label={t("coupons.stateLabel")} className="flex flex-wrap gap-1.5">
          {(["all", "open", "won", "lost"] as const).map((s) => (
            <Button key={s} variant={f.state === s ? "default" : "secondary"} aria-pressed={f.state === s} onClick={() => set({ state: s })}>
              {t(`coupons.states.${s}`)} ({s === "all" ? rest.length : rest.filter((k) => stateOf(k) === s).length})
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {modes.length > 1 && <Pick label={t("coupons.modeLabel")} value={f.mode} set={(mode) => set({ mode })} options={[["all", t("coupons.bothModes")], ["online", "online"], ["offline", "offline"]]} />}
          {styles.length > 1 && <Pick label={t("coupons.styleLabel")} value={f.style} set={(style) => set({ style })} options={[["all", t("coupons.allStyles")], ...styles.map((s): [string, string] => [s, styleName(s)])]} />}
          <Input value={f.text} onChange={(e) => set({ text: e.target.value })} aria-label={t("coupons.searchLabel")} placeholder={t("coupons.search")} className="w-44 bg-card" />
        </div>
        <div className="flex items-center gap-2">
          {t("coupons.sort")}:
          <Pick label={t("coupons.sortBy")} value={sort} set={(sort) => set({ sort })} options={Object.keys(SORTS).map((k) => [k, t(`coupons.sorts.${k as "ts"}`)])} />
          <Button variant="outline" onClick={() => set({ desc: !desc })}>{desc ? <ArrowDown /> : <ArrowUp />}{desc ? t("coupons.desc") : t("coupons.asc")}</Button>
        </div>
        {isFiltered(tab) && <Button variant="outline" onClick={() => clearFilters(tab)}>{t("list.reset")}</Button>}
      </div>
      {!rows.length && <Note>{t("coupons.none")}</Note>}
      <div className="grid grid-cols-1 gap-3">
        {rows.slice(0, shown).map((k) => <CouponCard key={k.id} k={k} open={k.id === opened} reload={reload} />)}
      </div>
      {shown < rows.length && <Button variant="outline" className="mt-3" onClick={() => setShown(shown + 50)}>{t("list.more")} ({t("list.shown", { n: shown, of: rows.length })})</Button>}
      {rows.length > 0 && <Footer rows={rows} />}
    </>
  )
}

export function Coupons({ opened }: { opened?: number }) {
  const { t } = useTranslation()
  const { data, error, reload } = useApi<Coupon[]>("coupons")
  const [busy, setBusy] = useState(false)

  async function settle() {
    setBusy(true)
    try {
      const r = await call<{ open: number }>("settle", {})
      toast.success(r.open ? t("act.settled", { count: r.open }) : t("coupons.allSettled"))
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <Title hint={t("coupons.hint")}>{t("tab.kupony")}</Title>
      {error ? <Note error>{error}</Note> : !data ? <Note>{t("coupons.loading")}</Note> : !data.length ? (
        <Note>{t("coupons.empty")}</Note>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-x-8 gap-y-2">
            <Balance mode="online" all={data} />
            <Balance mode="offline" all={data} />
            <Button onClick={settle} disabled={busy}>{t("coupons.settle")}</Button>
          </div>
          <CouponList tab="kupony" all={data} opened={opened} reload={reload} />
        </>
      )}
    </section>
  )
}
