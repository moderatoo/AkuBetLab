import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { announceFresh, call, key, odds, useFresh, type Leg, type Priced } from "@/lib/api"

export type Mode = "online" | "offline"

/** Wycena kuponu liczona w Pythonie z aktualnych kursow; odswieza sie po zmianie typow albo stawki. */
export function usePrice(picks: Leg[], stake: string) {
  const [priced, setPriced] = useState<Priced & { body: string }>()
  const [error, setError] = useState("")
  const [tick, setTick] = useState(0)
  const fresh = useFresh()
  const body = JSON.stringify({
    stake: Number(stake.replace(",", ".")),
    picks: picks.map(({ match, market, pick }) => ({ match, market, pick })),
  })
  useEffect(() => {
    if (!picks.length) return
    const c = new AbortController()
    const t = setTimeout(
      () =>
        call<Priced>("slip", JSON.parse(body), c.signal).then(
          (r) => {
            setPriced({ ...r, body })
            setError("")
          },
          (e) => {
            if (c.signal.aborted) return
            setPriced(undefined)
            setError(e.message)
          }
        ),
      150
    )
    return () => {
      clearTimeout(t)
      c.abort()
    }
  }, [body, picks.length, fresh, tick])

  /** Pyta STS o aktualne kursy tych typow. Zwraca opis zmian wzgledem tego, co widac na ekranie. */
  async function check(): Promise<Check> {
    const r = await call<{ failed: number; odds: Record<string, number | null> }>("odds", JSON.parse(body))
    const changed = (priced?.body === body ? priced.picks : []).filter((x) => r.odds[key(x)] !== x.odds).map((x) => {
      const now = r.odds[key(x)]
      return `${x.name}: ${odds(x.odds)} → ${now ? odds(now) : "kurs niedostępny"}`
    })
    if (changed.length) announceFresh() // takze listy na zakladkach
    else setTick((t) => t + 1)
    return { failed: r.failed, changed }
  }
  return { priced, error, body, check, ready: !error && priced?.body === body }
}

export type Check = { failed: number; changed: string[] }
export const showChanges = (changed: string[]) =>
  toast.warning("Kursy się zmieniły", { id: "kursy", duration: 12000, description: changed.slice(0, 5).join("; ") + (changed.length > 5 ? ` i ${changed.length - 5} innych` : "") })

type PlayProps = { check: () => Promise<Check>; body: string; ready: boolean; style: string; played: (mode: Mode, id: number) => void }

/** Oba przyciski zapisuja kupon w historii; online oznacza, ze uzytkownik postawi go sam w STS. */
export function PlayButtons({ check, body, ready, style, played }: PlayProps) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState("")
  async function play(mode: Mode) {
    setBusy(true)
    try {
      const { failed, changed } = await check().catch(() => ({ failed: 1, changed: [] }))
      if (changed.length) {
        showChanges(changed)
        toast.info("Kupon nie jest jeszcze zapisany. Sprawdź nowe kursy i kliknij ponownie.", { duration: 12000 })
        return
      }
      if (failed) toast.warning("Nie udało się sprawdzić wszystkich kursów w STS. Zapisuję ostatnie znane.")
      const { id } = await call<{ id: number }>("coupons", { ...JSON.parse(body), mode, style })
      setDone(body)
      toast.success(mode === "online" ? `Kupon ${id} zapisany. Teraz postaw go w STS.` : `Kupon ${id} zapisany offline`)
      played(mode, id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (done === body) return <p className="py-2 font-medium">Zapisany w zakładce Kupony</p>
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="lg" className="flex-1 text-base" disabled={busy || !ready} onClick={() => play("online")}>Zagraj online</Button>
      <Button size="lg" className="flex-1 bg-offline text-base text-offline-foreground hover:bg-offline/85" disabled={busy || !ready} onClick={() => play("offline")}>
        Zagraj offline
      </Button>
    </div>
  )
}

export function StakeInput({ id, stake, setStake, className = "" }: { id: string; stake: string; setStake: (s: string) => void; className?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="text-base">Stawka w zł</Label>
      <Input id={id} inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)}
        className={`w-24 text-right font-heading text-lg font-bold md:text-lg ${className}`} />
    </div>
  )
}
