import { RefreshCw, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { legText, OddsTip } from "@/components/bits"
import { PlayButtons, showChanges, StakeInput, usePrice, type Mode } from "@/components/play"
import { chance, key, odds, time, zl, type Leg } from "@/lib/api"

const EVERY = 30 // sekund miedzy sprawdzeniami kursow

/** Pilnuje kursow na kuponie, dopoki strona jest widoczna. Po awarii czeka na klikniecie, zeby nie meczyc STS. */
function useWatch(matches: string, check: ReturnType<typeof usePrice>["check"]) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const running = useRef(false)
  async function run() {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const r = await check()
      setFailed(r.failed > 0)
      if (r.changed.length) showChanges(r.changed)
    } catch {
      setFailed(true)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    if (!matches || failed) return
    const go = () => document.hidden || latest.current()
    const first = setTimeout(go, 1500), t = setInterval(go, EVERY * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [matches, failed])
  return { busy, failed, run }
}

type Props = {
  picks: Leg[]
  remove: (x: Leg) => void
  clear: () => void
  stake: string
  setStake: (s: string) => void
  played: (mode: Mode, id: number) => void
}

export function Ticket({ picks, remove, clear, stake, setStake, played }: Props) {
  const { t } = useTranslation()
  const { priced, error, body, ready, check } = usePrice(picks, stake)
  const watch = useWatch(picks.map((x) => x.match).sort().join(), check)
  const current = new Map(priced?.picks.map((x) => [key(x), x]))
  const oldest = priced?.picks.map((x) => x.ts ?? "").sort()[0]
  return (
    <aside id="kupon" aria-label={t("ticket.title")} className="ticket flex flex-col gap-3 rounded-t-lg p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-14rem)]">
      <div className="flex items-baseline justify-between">
        <h2 className="font-heading text-2xl font-bold">{t("ticket.title")}</h2>
        {picks.length > 0 && (
          <button onClick={clear} className="rounded-sm text-sm font-medium underline underline-offset-2">
            {t("ticket.clear")}
          </button>
        )}
      </div>
      {!picks.length ? (
        <p>{t("ticket.empty")}</p>
      ) : (
        <>
          <ul className="-mr-2 min-h-16 flex-1 divide-y divide-dashed divide-ink/40 overflow-y-auto pr-2">
            {picks.map((x) => (
              <li key={key(x)} className="flex items-start gap-2 border-ink/40 py-2">
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="truncate font-medium" title={x.name}>{x.name}</div>
                  <div className="text-sm">{legText(x)}</div>
                </div>
                <OddsTip leg={current.get(key(x)) ?? x}><span tabIndex={0} className="rounded-sm font-heading text-lg font-bold">{odds((current.get(key(x)) ?? x).odds)}</span></OddsTip>
                <button onClick={() => remove(x)} aria-label={t("ticket.remove", { name: x.name })} className="mt-0.5 rounded-sm p-1 hover:bg-ink/15">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>
              {watch.failed ? <b>{t("ticket.checkFailed")}</b>
                : oldest ? <>{t("ticket.oddsFrom")} <b>{time(oldest)}</b>, {t("ticket.every", { s: EVERY })}</> : t("ticket.checking")}
            </span>
            <button onClick={watch.run} disabled={watch.busy} className="flex shrink-0 items-center gap-1 rounded-sm px-1 py-0.5 font-medium underline underline-offset-2 hover:bg-ink/15">
              <RefreshCw className={`size-4 ${watch.busy ? "motion-safe:animate-spin" : ""}`} /> {t("ticket.checkNow")}
            </button>
          </div>
          <div className="border-t-2 border-ink pt-3">
            <StakeInput id="stawka" stake={stake} setStake={setStake} className="border-ink/50 bg-white/60 text-ink dark:bg-white/60" />
          </div>
          {error ? (
            <p role="alert" className="rounded-md bg-ink p-3 text-sm text-ticket">{error}</p>
          ) : (
            priced && (
              <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5">
                <dt>{t("ticket.picks")}</dt><dd className="text-right font-medium">{priced.picks.length}</dd>
                <dt>{t("ticket.odds")}</dt><dd className="text-right font-medium">{odds(priced.odds)}</dd>
                <dt>{t("col.chance")}</dt><dd className="text-right font-medium">{chance(priced.p)}</dd>
                <dt>{t("ticket.avg")}</dt><dd className="text-right font-medium">{zl(priced.avg)}</dd>
                <dt className="pt-1 font-medium">{t("ticket.win")}</dt>
                <dd className="text-right font-heading text-3xl font-bold">{zl(priced.win)}</dd>
              </dl>
            )
          )}
          <PlayButtons check={check} body={body} ready={ready} style="wlasny"
            played={(mode, id) => {
              clear()
              played(mode, id)
            }} />
        </>
      )}
    </aside>
  )
}
