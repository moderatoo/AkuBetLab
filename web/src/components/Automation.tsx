import { Plus, Power, PowerOff, Trash2, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Note, num, Title } from "@/components/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { call, stepNames, styleName, useApi, when } from "@/lib/api"
import i18n from "@/lib/i18n"

type Settings = { enabled: boolean; times: string[]; inspiracje: number; simulator: boolean; coupons: number; stake: number; off: string[] }
type State = Settings & { supported: boolean; exists: boolean; running: boolean; next: string | null; strategies: string[]; last: { at: string; finished: boolean; failed: string[] } | null }
type Draft = Omit<Settings, "inspiracje" | "coupons" | "stake"> & { inspiracje: string; coupons: string; stake: string }

const BOX = "size-6 shrink-0 accent-primary"
const toDraft = (s: State): Draft => ({
  enabled: s.enabled, times: s.times.length ? s.times : ["10:00"], inspiracje: String(s.inspiracje),
  simulator: s.simulator, coupons: String(s.coupons), stake: String(s.stake).replace(".", ","), off: s.off,
})
const whole = (s: string, lo: number, hi: number) => /^\d+$/.test(s.trim()) && Number(s) >= lo && Number(s) <= hi

function Panel({ title, on, toggle, children }: { title: string; on: boolean; toggle: (on: boolean) => void; children: ReactNode }) {
  return (
    <section className={`rounded-lg border border-t-4 bg-card p-5 ${on ? "border-t-primary" : "border-t-muted-foreground"}`}>
      <label className="flex cursor-pointer items-center gap-3">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} className={BOX} />
        <span className="font-heading text-xl font-bold">{title}</span>
        <span className={`ml-auto flex items-center gap-2 rounded-full px-3 py-1 font-semibold ${on ? "bg-primary text-primary-foreground" : "bg-muted-foreground text-background"}`}>
          {on ? <Power className="size-4" aria-hidden /> : <PowerOff className="size-4" aria-hidden />}
          {i18n.t(on ? "auto.on" : "auto.off")}
        </span>
      </label>
      <div className={`mt-4 grid gap-5 ${on ? "" : "opacity-60"}`}>{children}</div>
    </section>
  )
}

function NumberField({ id, label, hint, value, set, ok }: { id: string; label: string; hint: string; value: string; set: (v: string) => void; ok: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="block font-medium">{label}</label>
      <Input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} aria-invalid={!ok} aria-describedby={`${id}-opis`} className="mt-1 h-9 w-24 bg-background" />
      <p id={`${id}-opis`} className={`mt-1 text-sm ${ok ? "text-muted-foreground" : "text-destructive"}`}>{hint}</p>
    </div>
  )
}

function Last({ s }: { s: State }) {
  const { last } = s
  const t = i18n.t
  return (
    <div className="mb-4 flex flex-wrap gap-x-8 gap-y-1">
      <p>{t("auto.next")}: <b>{s.next ? when(s.next) : s.exists ? t("auto.nextOff") : t("auto.nextNone")}</b></p>
      <p>
        {s.running ? <b>{t("auto.running")}</b> : !last ? t("auto.never") : (
          <>{t("auto.last")}: <b>{when(last.at)}</b>,{" "}
            {!last.finished ? <b className="text-destructive">{t("auto.interrupted")}</b>
              : last.failed.length ? <b className="text-destructive">{t("auto.failed", { list: stepNames(last.failed) })}</b>
              : <b className="text-good">{t("auto.ok")}</b>}</>
        )}
      </p>
    </div>
  )
}

export function Automation() {
  const { t } = useTranslation()
  const { data, error, reload } = useApi<State>("automation")
  const [edited, setEdited] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const d = edited ?? (data && toDraft(data))
  const set = (x: Partial<Draft>) => d && setEdited({ ...d, ...x })
  const okInspiracje = !!d && whole(d.inspiracje, 0, 100), okCoupons = !!d && whole(d.coupons, 1, 5)
  const stake = d ? num(d.stake, 0) : 0
  const okStake = stake >= 2 && stake <= 1000
  const okTimes = !!d && d.times.every(Boolean)

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      toast.success(done)
      setSure(false)
      setEdited(undefined)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const body = (x: object) => ({ ...d, inspiracje: Number(d?.inspiracje), coupons: Number(d?.coupons), stake, ...x })
  const save = () => run(() => call("automation", body({}), undefined, "PUT"), t("auto.saved"))
  const create = () => run(() => call("automation", body({ create: true, enabled: true }), undefined, "PUT"), t("auto.created"))
  const remove = () => run(() => call("automation", {}, undefined, "DELETE"), t("auto.removed"))
  const ok = okInspiracje && okCoupons && okStake && okTimes

  return (
    <section>
      <Title hint={t("auto.hint")}>{t("tab.automaty")}</Title>
      {error ? <Note error>{error}</Note> : !data || !d ? <Note>{t("auto.loading")}</Note> : (
        <form onSubmit={(e) => {
          e.preventDefault()
          save()
        }}>
          <Last s={data} />
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {!data.supported ? (
              <section className="rounded-lg border border-t-4 border-t-muted-foreground bg-card p-5">
                <h3 className="font-heading text-xl font-bold">{t("auto.collect")}</h3>
                <p className="mt-3">{t("auto.windowsOnly")}</p>
              </section>
            ) : !data.exists ? (
              <section className="rounded-lg border border-t-4 border-t-muted-foreground bg-card p-5">
                <h3 className="font-heading text-xl font-bold">{t("auto.collect")}</h3>
                <p className="my-3">{t("auto.missing")}</p>
                <Button type="button" size="lg" disabled={busy || !ok} onClick={create}><Plus /> {busy ? t("auto.creating") : t("auto.create")}</Button>
              </section>
            ) : (
            <Panel title={t("auto.collect")} on={d.enabled} toggle={(enabled) => set({ enabled })}>
              <p className="text-muted-foreground">{t("auto.collectInfo")}</p>
              <fieldset>
                <legend className="font-medium">{t("auto.daily")}</legend>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {d.times.map((tm, i) => (
                    <span key={i} className="flex items-center rounded-md border bg-background">
                      <input type="time" required value={tm} aria-label={t("auto.hour", { n: i + 1 })} className="h-9 rounded-md bg-transparent px-2 dark:[color-scheme:dark]"
                        onChange={(e) => set({ times: d.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                      {d.times.length > 1 && (
                        <button type="button" aria-label={t("auto.removeHour", { time: tm })} onClick={() => set({ times: d.times.filter((_, j) => j !== i) })} className="rounded-sm p-2 hover:text-destructive">
                          <X className="size-4" />
                        </button>
                      )}
                    </span>
                  ))}
                  {d.times.length < 6 && <Button type="button" variant="outline" onClick={() => set({ times: [...d.times, "18:00"] })}><Plus /> {t("auto.addHour")}</Button>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{t("auto.hoursInfo")}</p>
              </fieldset>
              <NumberField id="inspiracje-ile" label={t("auto.inspiracje")} value={d.inspiracje} set={(inspiracje) => set({ inspiracje })} ok={okInspiracje}
                hint={t("auto.inspiracjeHint")} />
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                {!sure ? <Button type="button" variant="ghost" onClick={() => setSure(true)}><Trash2 /> {t("auto.remove")}</Button> : (
                  <>
                    {t("auto.removeAsk")}
                    <Button type="button" variant="destructive" disabled={busy} onClick={remove}>{t("coupons.deleteYes")}</Button>
                    <Button type="button" variant="outline" onClick={() => setSure(false)}>{t("coupons.keep")}</Button>
                  </>
                )}
              </div>
            </Panel>
            )}
            <Panel title={t("tab.symulator")} on={d.simulator} toggle={(simulator) => set({ simulator })}>
              <p className="text-muted-foreground">{t("auto.simInfo")}</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField id="ile-kuponow" label={t("auto.coupons")} value={d.coupons} set={(coupons) => set({ coupons })} ok={okCoupons}
                  hint={t("auto.couponsHint")} />
                <NumberField id="stawka-sym" label={t("auto.stake")} value={d.stake} set={(v) => set({ stake: v })} ok={okStake}
                  hint={t("auto.stakeHint")} />
              </div>
              <fieldset>
                <legend className="font-medium">{t("auto.strategies")}</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {data.strategies.map((s) => (
                    <label key={s} className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={!d.off.includes(s)} className={BOX}
                        onChange={(e) => set({ off: e.target.checked ? d.off.filter((x) => x !== s) : [...d.off, s] })} />
                      {styleName(s)}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{t("auto.strategyOff")}</p>
              </fieldset>
            </Panel>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={busy || !edited || !ok}>{busy ? t("auto.saving") : t("auto.save")}</Button>
            {edited && !busy && <Button type="button" size="lg" variant="outline" onClick={() => setEdited(undefined)}>{t("auto.revert")}</Button>}
            {edited && !busy && <span className="text-muted-foreground">{t("auto.unsaved")}</span>}
          </div>
        </form>
      )}
    </section>
  )
}
