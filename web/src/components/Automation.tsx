import { Plus, Power, PowerOff, Trash2, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"

import { Note, num, Title } from "@/components/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { call, STYLES, useApi, when } from "@/lib/api"

type Settings = { enabled: boolean; times: string[]; strefa: number; simulator: boolean; coupons: number; stake: number; off: string[] }
type State = Settings & { supported: boolean; exists: boolean; running: boolean; next: string | null; strategies: string[]; last: { at: string; finished: boolean; failed: string[] } | null }
type Draft = Omit<Settings, "strefa" | "coupons" | "stake"> & { strefa: string; coupons: string; stake: string }

const BOX = "size-5 shrink-0 accent-primary"
const toDraft = (s: State): Draft => ({
  enabled: s.enabled, times: s.times.length ? s.times : ["10:00"], strefa: String(s.strefa),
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
          {on ? "Włączone" : "Wyłączone"}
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
  return (
    <div className="mb-4 flex flex-wrap gap-x-8 gap-y-1">
      <p>Następne uruchomienie: <b>{s.next ? when(s.next) : s.exists ? "brak, automat jest wyłączony" : "brak, nie ma automatu"}</b></p>
      <p>
        {s.running ? <b>Właśnie pobiera dane.</b> : !last ? "Automat jeszcze nie pobierał danych na tym komputerze." : (
          <>Ostatnie: <b>{when(last.at)}</b>,{" "}
            {!last.finished ? <b className="text-destructive">przerwane przed końcem</b>
              : last.failed.length ? <b className="text-destructive">nie udało się: {last.failed.join(", ")}</b>
              : <b className="text-good">bez błędów</b>}</>
        )}
      </p>
    </div>
  )
}

export function Automation() {
  const { data, error, reload } = useApi<State>("automation")
  const [edited, setEdited] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const d = edited ?? (data && toDraft(data))
  const set = (x: Partial<Draft>) => d && setEdited({ ...d, ...x })
  const okStrefa = !!d && whole(d.strefa, 0, 100), okCoupons = !!d && whole(d.coupons, 1, 5)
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

  const body = (x: object) => ({ ...d, strefa: Number(d?.strefa), coupons: Number(d?.coupons), stake, ...x })
  const save = () => run(() => call("automation", body({}), undefined, "PUT"), "Ustawienia zapisane")
  const create = () => run(() => call("automation", body({ create: true, enabled: true }), undefined, "PUT"), "Automat założony i włączony")
  const remove = () => run(() => call("automation", {}, undefined, "DELETE"), "Automat usunięty z Windows")
  const ok = okStrefa && okCoupons && okStake && okTimes

  return (
    <section>
      <Title hint="Co program robi sam, bez klikania. Prawdziwego zakładu w STS nie stawia nigdy.">Automaty</Title>
      {error ? <Note error>{error}</Note> : !data || !d ? <Note>Sprawdzam harmonogram…</Note> : (
        <form onSubmit={(e) => {
          e.preventDefault()
          save()
        }}>
          <Last s={data} />
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {!data.supported ? (
              <section className="rounded-lg border border-t-4 border-t-muted-foreground bg-card p-5">
                <h3 className="font-heading text-xl font-bold">Pobieranie danych</h3>
                <p className="mt-3">Automat działa na razie tylko na Windows. Tutaj klikaj „Odśwież dane” u góry strony. Pobiera to wszystko, także kupony ze Strefy.</p>
              </section>
            ) : !data.exists ? (
              <section className="rounded-lg border border-t-4 border-t-muted-foreground bg-card p-5">
                <h3 className="font-heading text-xl font-bold">Pobieranie danych</h3>
                <p className="my-3">
                  Na tym komputerze nie ma automatu. Po założeniu Windows sam codziennie pobierze kursy, wyniki, prognozy i kupony ze Strefy, nawet gdy ten program jest zamknięty.
                  Godziny ustawisz zaraz potem.
                </p>
                <Button type="button" size="lg" disabled={busy || !ok} onClick={create}><Plus /> {busy ? "Zakładam…" : "Załóż automat"}</Button>
              </section>
            ) : (
            <Panel title="Pobieranie danych" on={d.enabled} toggle={(enabled) => set({ enabled })}>
              <p className="text-muted-foreground">
                Ten automat ściąga kursy, wyniki, prognozy i kupony ze Strefy. Uruchamia go Harmonogram zadań Windows (zadanie „akubetlab”), więc działa także wtedy, gdy ten program jest zamknięty.
              </p>
              <fieldset>
                <legend className="font-medium">Codziennie o godzinie</legend>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {d.times.map((t, i) => (
                    <span key={i} className="flex items-center rounded-md border bg-background">
                      <input type="time" required value={t} aria-label={`Godzina ${i + 1}`} className="h-9 rounded-md bg-transparent px-2 dark:[color-scheme:dark]"
                        onChange={(e) => set({ times: d.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                      {d.times.length > 1 && (
                        <button type="button" aria-label={`Usuń godzinę ${t}`} onClick={() => set({ times: d.times.filter((_, j) => j !== i) })} className="rounded-sm p-2 hover:text-destructive">
                          <X className="size-4" />
                        </button>
                      )}
                    </span>
                  ))}
                  {d.times.length < 6 && <Button type="button" variant="outline" onClick={() => set({ times: [...d.times, "18:00"] })}><Plus /> Dodaj godzinę</Button>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Najwyżej 6 razy dziennie. Musisz być zalogowany w Windows. Gdy komputer jest wtedy wyłączony, dane pobiorą się po włączeniu. Godziny dotyczą tylko tego komputera.
                </p>
              </fieldset>
              <NumberField id="strefa-ile" label="Nowe kupony ze Strefy za każdym razem" value={d.strefa} set={(strefa) => set({ strefa })} ok={okStrefa}
                hint="Od 0 do 100, a 0 wyłącza. Jeden kupon trwa 3 sekundy, żeby STS nas nie zablokował." />
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                {!sure ? <Button type="button" variant="ghost" onClick={() => setSure(true)}><Trash2 /> Usuń automat z Windows</Button> : (
                  <>
                    Usunąć automat? Zebrane dane i kupony zostaną, a automat można założyć ponownie.
                    <Button type="button" variant="destructive" disabled={busy} onClick={remove}>Usuń</Button>
                    <Button type="button" variant="outline" onClick={() => setSure(false)}>Zostaw</Button>
                  </>
                )}
              </div>
            </Panel>
            )}
            <Panel title="Symulator" on={d.simulator} toggle={(simulator) => set({ simulator })}>
              <p className="text-muted-foreground">Po każdym pobraniu danych, także z przycisku „Odśwież dane”, gra na papierze i rozlicza kupony.</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField id="ile-kuponow" label="Kupony na strategię dziennie" value={d.coupons} set={(coupons) => set({ coupons })} ok={okCoupons}
                  hint="Od 1 do 5. Każdy kolejny ma inne mecze, więc słabsze typy." />
                <NumberField id="stawka-sym" label="Stawka na kupon w zł" value={d.stake} set={(v) => set({ stake: v })} ok={okStake}
                  hint="Od 2 zł. Dotyczy tylko nowych kuponów." />
              </div>
              <fieldset>
                <legend className="font-medium">Strategie, które grają</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {data.strategies.map((s) => (
                    <label key={s} className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={!d.off.includes(s)} className={BOX}
                        onChange={(e) => set({ off: e.target.checked ? d.off.filter((x) => x !== s) : [...d.off, s] })} />
                      {STYLES[s] ?? s}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">Wyłączona strategia zachowuje dotychczasowe kupony i wyniki.</p>
              </fieldset>
            </Panel>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={busy || !edited || !ok}>{busy ? "Zapisuję…" : "Zapisz ustawienia"}</Button>
            {edited && !busy && <Button type="button" size="lg" variant="outline" onClick={() => setEdited(undefined)}>Cofnij zmiany</Button>}
            {edited && !busy && <span className="text-muted-foreground">Masz niezapisane zmiany.</span>}
          </div>
        </form>
      )}
    </section>
  )
}
