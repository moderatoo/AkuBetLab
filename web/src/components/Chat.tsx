import { Check, ExternalLink, MessageCircle, Send, Settings, Trash2, X } from "lucide-react"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import { toast } from "sonner"

import { Market, Note } from "@/components/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { call, odds, useApi, type Leg } from "@/lib/api"
import { getView, isViewTab } from "@/lib/view"

type Provider = { id: string; name: string; keys: string | null; has_key: boolean; model: string | null; url: string | null }
type Ai = { active: string | null; providers: Provider[] }
type Message = { role: "user" | "assistant"; text: string; coupon?: Leg[] | null; done?: string[]; info?: string }
/** Zmiany na stronie, o ktore prosi AI; wykonuje je App. */
export type Action =
  | { kind: "view"; tab: string; filters: Record<string, unknown> | null }
  | { kind: "slip"; picks: Leg[]; stake: number }
  | { kind: "offline"; picks: Leg[]; stake: number }
  | { kind: "run"; what: "odswiez_dane" | "rozlicz_kupony" }
type Reply = { text: string; actions: Action[]; model: string; tokens_in: number; tokens_out: number }

const IDEAS = [
  "Co ciekawego jest dziś do zagrania?",
  "Złóż mi rozsądny kupon za 2 zł na najbliższą dobę i wyjaśnij wybór.",
  "Jak idą moje kupony i co najczęściej je psuje?",
  "Pokaż mecze z najwyższą szansą i kursem od 1,40.",
]
const ICON = "rounded-md p-2 hover:bg-black/20 disabled:opacity-50"

function stored(): Message[] {
  try {
    const x = JSON.parse(localStorage.getItem("czat") ?? "[]")
    return Array.isArray(x) ? x : []
  } catch {
    return []
  }
}

function Model({ p, saved }: { p: Provider; saved: (a: Ai) => void }) {
  const [model, setModel] = useState(p.model ?? "")
  const { data, error } = useApi<string[]>(`ai/models/${p.id}`)
  const use = () => call<Ai>("ai/active", { provider: p.id, model: model.trim() }, undefined, "PUT").then((a) => {
    saved(a)
    toast.success("Model zapisany")
  }, (e) => toast.error(e.message))
  return (
    <form className="mt-4" onSubmit={(e) => {
      e.preventDefault()
      use()
    }}>
      <label htmlFor="model" className="block font-medium">Model</label>
      <div className="mt-1 flex flex-wrap gap-2">
        <Input id="model" list="modele" value={model} onChange={(e) => setModel(e.target.value)} onFocus={(e) => e.target.select()} className="h-9 w-80 max-w-full bg-background" />
        <datalist id="modele">{data?.map((m) => <option key={m} value={m} />)}</datalist>
        <Button type="submit" size="lg" variant="secondary" disabled={!model.trim() || model.trim() === p.model}>Zapisz model</Button>
      </div>
      <p className={`mt-1 text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}>
        {error || (data ? `Do wyboru: ${data.length}. Wyczyść pole, żeby zobaczyć listę. ${p.id === "local" ? "Model musi obsługiwać narzędzia (tools)." : "Mocniejszy model odpowiada lepiej, ale kosztuje więcej."}` : "Pobieram listę modeli…")}
      </p>
    </form>
  )
}

function Connection({ ai, saved }: { ai: Ai; saved: (a: Ai) => void }) {
  const [id, setId] = useState(ai.active ?? ai.providers[0].id)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const p = ai.providers.find((x) => x.id === id)!
  const local = id === "local"
  const [url, setUrl] = useState(ai.providers.find((x) => x.id === "local")?.url ?? "http://localhost:11434")

  async function run(f: () => Promise<Ai>, done: string) {
    setBusy(true)
    try {
      saved(await f())
      setKey("")
      toast.success(done)
    } catch (e) {
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Połączenie z AI" className="mb-4 rounded-lg border bg-card p-4">
      <h3 className="font-heading text-xl font-bold">Połączenie z AI</h3>
      <p className="max-w-[75ch] text-muted-foreground">
        Wybierz firmę i wklej jej klucz API albo podłącz model działający na Twoim komputerze. Możesz zapisać kilka połączeń, a czat używa zawsze jednego. Za odpowiedzi firmy płacisz według jej cennika,
        dlatego ustaw na jej stronie miesięczny limit wydatków.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Select value={id} onValueChange={(v) => {
          setId(v)
          setKey("")
        }}>
          <SelectTrigger aria-label="Firma" className="bg-background"><SelectValue /></SelectTrigger>
          <SelectContent>{ai.providers.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}{x.has_key ? " (zapisane)" : ""}</SelectItem>)}</SelectContent>
        </Select>
        {p.has_key && (p.id === ai.active ? <b className="text-good">Czat używa tego połączenia</b> : (
          <Button disabled={busy} onClick={() => run(() => call<Ai>("ai/active", { provider: p.id, model: p.model }, undefined, "PUT"), `Czat używa teraz: ${p.name}`)}>Używaj tego połączenia</Button>
        ))}
        {p.has_key && <Button variant="outline" disabled={busy} onClick={() => run(() => call<Ai>(`ai/key/${p.id}`, {}, undefined, "DELETE"), "Połączenie usunięte")}><Trash2 /> {local ? "Usuń połączenie" : "Usuń klucz"}</Button>}
      </div>
      <form className="mt-4" onSubmit={(e) => {
        e.preventDefault()
        run(() => call<Ai>("ai/key", { provider: p.id, key, url: local ? url : null }, undefined, "PUT"), local ? "Połączenie działa i jest zapisane" : "Klucz działa i jest zapisany")
      }}>
        {local && (
          <div className="mb-3">
            <label htmlFor="adres" className="block font-medium">Adres programu z modelem</label>
            <Input id="adres" value={url} spellCheck={false} onChange={(e) => setUrl(e.target.value)} className="mt-1 h-9 w-80 max-w-full bg-background" />
            <p className="mt-1 max-w-[75ch] text-sm text-muted-foreground">
              Ollama: http://localhost:11434, LM Studio: http://localhost:1234. Inny komputer w domu: jego adres IP, np. http://192.168.1.20:1234. Adresy z internetu są zablokowane.
            </p>
          </div>
        )}
        <label htmlFor="klucz" className="block font-medium">{local ? "Klucz (zwykle pusty)" : p.has_key ? "Nowy klucz API (zastąpi zapisany)" : "Klucz API"}</label>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Input id="klucz" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} className="h-9 w-80 max-w-full bg-background" />
          <Button type="submit" size="lg" disabled={busy || (local ? !url.trim() : key.trim().length < 8)}>{busy ? "Sprawdzam…" : "Sprawdź i zapisz"}</Button>
          {p.keys && <a href={p.keys} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-sm text-primary underline underline-offset-2">
            Skąd wziąć klucz <ExternalLink className="size-3.5" aria-label="(nowa karta)" />
          </a>}
        </div>
        <p className="mt-1 max-w-[75ch] text-sm text-muted-foreground">
          {local ? "Rozmowa i dane nie wychodzą do internetu i nic nie kosztują. Odpowiedzi są wolniejsze i słabsze niż z dużych płatnych modeli, więc sprawdzaj liczby na stronie."
            : "Klucz chroni system operacyjny i zna go tylko to konto na tym komputerze. Nie trafia do bazy, OneDrive ani repozytorium."}
        </p>
      </form>
      {p.has_key && <Model key={p.id + p.model} p={p} saved={saved} />}
    </section>
  )
}

const Rich = ({ text }: { text: string }) => (
  <div className="max-w-[75ch] break-words whitespace-pre-wrap">
    {text.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}
  </div>
)

function Offer({ legs }: { legs: Leg[] }) {
  return (
    <ul className="mt-3 divide-y rounded-md border bg-background px-3 py-1">
      {legs.map((x) => (
        <li key={x.match} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <span className="font-medium">{x.name}</span><Market {...x} /><b className="ml-auto font-heading text-lg">{odds(x.odds)}</b>
        </li>
      ))}
    </ul>
  )
}

/** Przesuwanie okna za gorny pasek; pasek nie moze uciec poza ekran. */
function useDrag() {
  const box = useRef<HTMLElement>(null)
  const [at, setAt] = useState({ x: 0, y: 0 })
  function down(e: PointerEvent<HTMLElement>) {
    if (!box.current || e.button !== 0 || (e.target as Element).closest("button") || innerWidth < 640) return
    const r = box.current.getBoundingClientRect(), bar = e.currentTarget, from = { x: e.clientX - at.x, y: e.clientY - at.y }
    const left = r.left - at.x, top = r.top - at.y
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
    bar.setPointerCapture(e.pointerId)
    bar.onpointermove = (m) => setAt({
      x: clamp(m.clientX - from.x, -left, innerWidth - left - r.width),
      y: clamp(m.clientY - from.y, -top, innerHeight - top - 60),
    })
    bar.onpointerup = bar.onpointercancel = () => (bar.onpointermove = null)
  }
  return { box, down, style: { translate: `${at.x}px ${at.y}px` }, reset: () => setAt({ x: 0, y: 0 }) }
}

type Props = { tab: string; picks: Leg[]; stake: string; act: (a: Action[]) => Promise<string[]> }

export function Chat({ tab, picks, stake, act }: Props) {
  const { data, error, reload } = useApi<Ai>("ai")
  const [messages, setMessages] = useState<Message[]>(stored)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState(false)
  const [open, setOpen] = useState(() => localStorage.getItem("czat-otwarty") === "1")
  const [unread, setUnread] = useState(false)
  const drag = useDrag()
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  // na komputerze okno staje obok zoltego kuponu, zeby bylo widac, co AI na nim zmienia
  // odpowiedz przychodzi po czasie, a w tym czasie mozna zmienic zakladke i kupon
  const latest = useRef({ act, open })
  useEffect(() => {
    latest.current = { act, open }
  })
  useEffect(() => localStorage.setItem("czat", JSON.stringify(messages.slice(-60))), [messages])
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" })
  }, [messages, busy, open])
  const active = data?.providers.find((p) => p.id === data.active)

  function toggle(on: boolean) {
    setOpen(on)
    setUnread(false)
    localStorage.setItem("czat-otwarty", on ? "1" : "0")
    if (on) {
      drag.reset()
      setTimeout(() => input.current?.focus())
    } else opener.current?.focus()
  }

  async function send(question: string) {
    if (!question.trim() || busy || !active) return
    const before = messages
    const all: Message[] = [...before, { role: "user", text: question.trim() }]
    setMessages(all)
    setText("")
    setBusy(true)
    try {
      const recent = all.slice(-21) // starsze wiadomosci tylko podnosilyby koszt
      const sent = recent.slice(recent.findIndex((m) => m.role === "user"))
      const screen = JSON.stringify({
        zakladka: tab, filtry: isViewTab(tab) ? getView(tab) : null, stawka: stake,
        zolty_kupon: picks.slice(0, 50).map((x) => ({ match: x.match, mecz: x.name, market: x.market, pick: x.pick })),
      }).slice(0, 12000)
      const r = await call<Reply>("chat", {
        screen,
        messages: sent.map((m, i) => {
          const done = sent[i - 1]?.done // model ma wiedziec, co program naprawde zrobil
          return { role: m.role, text: done?.length ? `[Program wykonał: ${done.join("; ")}]\n${m.text}` : m.text }
        }),
      })
      const done = r.actions.length ? await latest.current.act(r.actions) : []
      const coupon = r.actions.flatMap((a) => ("picks" in a ? a.picks : []))
      const info = `${r.model}, tokeny: ${r.tokens_in.toLocaleString("pl-PL")} przeczytane, ${r.tokens_out.toLocaleString("pl-PL")} napisane`
      const one = r.actions.filter((a) => "picks" in a).length === 1
      setMessages([...all, { role: "assistant", text: r.text, coupon: one && coupon.length ? coupon : null, done, info }])
      if (!latest.current.open) setUnread(true)
    } catch (e) {
      setMessages(before)
      setText(question)
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section ref={drag.box} id="czat" role="dialog" aria-label="Czat AI" hidden={!open} style={drag.style}
        onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && toggle(false)}
        className="fixed inset-x-2 top-2 bottom-2 z-40 flex flex-col overflow-hidden rounded-xl border-2 border-primary bg-background shadow-2xl [&[hidden]]:hidden sm:top-auto sm:right-5 sm:bottom-32 sm:left-auto lg:right-[calc(max(0px,(100vw-1700px)/2)+23.5rem)] lg:bottom-5 sm:h-[min(42rem,calc(100vh-9rem))] sm:w-105">
        <header onPointerDown={drag.down} className="flex items-center gap-1 bg-primary py-2 pr-2 pl-4 text-primary-foreground select-none sm:cursor-move sm:touch-none">
          <div className="min-w-0 flex-1">
            <h2 className="font-heading text-xl leading-tight font-bold">Czat AI</h2>
            {active && <p className="truncate text-sm">{active.name}, {active.model}</p>}
          </div>
          {messages.length > 0 && <button disabled={busy} onClick={() => setMessages([])} title="Nowa rozmowa" aria-label="Nowa rozmowa" className={ICON}><Trash2 className="size-5" /></button>}
          {active && <button onClick={() => setSettings(!settings)} aria-expanded={settings} title="Ustawienia AI" aria-label="Ustawienia AI" className={ICON}><Settings className="size-5" /></button>}
          <button onClick={() => toggle(false)} title="Zamknij czat" aria-label="Zamknij czat" className={ICON}><X className="size-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {error ? <Note error>{error}</Note> : !data ? <Note>Sprawdzam połączenie…</Note> : (
            <>
              {(settings || !active) && <Connection ai={data} saved={(a) => {
                if (a.active === "local") setSettings(true) // pierwszy model z listy moze nie umiec narzedzi, trzeba go wybrac
                reload()
              }} />}
              {active && !messages.length && (
                <>
                  <p className="mb-3 text-muted-foreground">
                    Zapytaj o mecze, kupony i statystyki albo poproś o filtr, kupon lub odświeżenie danych. Nie znam wiadomości z internetu i mogę się mylić. Zakład w STS zawsze stawiasz sam.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {IDEAS.map((x) => <Button key={x} variant="secondary" className="h-auto shrink py-2 text-left whitespace-normal" onClick={() => send(x)}>{x}</Button>)}
                  </div>
                </>
              )}
              {active && (
                <div role="log" aria-live="polite" className="grid grid-cols-1 gap-3">
                  {messages.map((m, i) => (
                    <div key={i} className={`max-w-full min-w-0 rounded-lg px-3 py-2 ${m.role === "user" ? "ml-8 justify-self-end bg-primary text-primary-foreground" : "justify-self-start border bg-card"}`}>
                      <span className="sr-only">{m.role === "user" ? "Ty:" : "AI:"}</span>
                      <Rich text={m.text} />
                      {m.coupon && <Offer legs={m.coupon} />}
                      {m.done?.map((x) => (
                        <p key={x} className={`mt-2 flex items-start gap-1.5 font-medium ${x.startsWith("Nie udało") ? "text-destructive" : "text-good"}`}>
                          {x.startsWith("Nie udało") ? <X className="mt-1 size-4 shrink-0" /> : <Check className="mt-1 size-4 shrink-0" />}{x}
                        </p>
                      ))}
                      {m.info && <p className="mt-2 text-sm text-muted-foreground">{m.info}</p>}
                    </div>
                  ))}
                  {busy && <p className="justify-self-start rounded-lg border bg-card px-3 py-2 text-muted-foreground motion-safe:animate-pulse">Sprawdzam dane i piszę odpowiedź. {active?.id === "local" ? "Lokalny model może potrzebować kilku minut." : "To może potrwać minutę."}</p>}
                </div>
              )}
              <div ref={end} />
            </>
          )}
        </div>
        {active && (
          <form className="flex items-end gap-2 border-t bg-card p-3" onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}>
            <textarea ref={input} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000} aria-label="Twoja wiadomość" placeholder="Napisz wiadomość. Enter wysyła."
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
                e.preventDefault()
                send(text)
              }}
              className="min-w-0 flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
            <Button type="submit" size="lg" disabled={busy || !text.trim()} aria-label="Wyślij"><Send /></Button>
          </form>
        )}
      </section>
      <button ref={opener} onClick={() => toggle(!open)} aria-expanded={open} aria-controls="czat"
        className={`fixed right-4 bottom-16 z-40 ${open ? "max-sm:hidden" : ""} flex h-13 items-center gap-2 rounded-full border-2 border-background bg-primary px-5 font-heading text-lg font-bold text-primary-foreground shadow-lg hover:brightness-110 sm:right-5 lg:bottom-5`}>
        {open ? <X className="size-5" /> : <MessageCircle className="size-5" />} {open ? "Zamknij czat" : "Czat AI"}
        {busy && !open && <span className="text-sm">pisze…</span>}
        {unread && <span className="rounded-full bg-ticket px-2 text-sm text-ink">nowa odpowiedź</span>}
      </button>
    </>
  )
}
