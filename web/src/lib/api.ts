import { useCallback, useEffect, useState } from "react"

import i18n, { lang } from "@/lib/i18n"

export type Leg = {
  match: string
  league: string
  kickoff: string
  name: string
  market: string
  pick: string
  odds: number
  p: number
  ps: number | null
  value: number
  src: string
  inspiracje: number
  za: string[]
  przeciw: string[]
  zulu: number | null
  ts: string | null
  first?: number | null
}
export type Summary = { odds: number; p: number; win: number; avg: number }
export type Priced = Summary & { picks: Leg[] }
export type Proposal = { style: string; picks: Leg[] }
export type InspiracjeRow = Omit<Leg, "p" | "ps" | "value" | "src" | "inspiracje" | "za" | "przeciw" | "zulu" | "ts" | "first"> & { count: number; ours: Leg | null }
export type Coupon = {
  id: number
  ts: string
  mode: "online" | "offline" | "symulator"
  style: string
  stake: number
  odds: number
  p: number
  win: number
  won: 0 | 1 | null
  paid: number | null
  picks: (Leg & { score: string | null; hit: boolean | null; void: boolean })[]
}

export type Strategy = {
  style: string
  coupons: number
  settled: number
  won: number
  won_expected: number
  staked: number
  legs: number
  legs_hit: number
  legs_expected: number
  points: { ts: string; balance: number; expected: number }[]
}

export async function call<T>(path: string, body?: unknown, signal?: AbortSignal, method = "POST"): Promise<T> {
  let r: Response
  try {
    r = await fetch("/api/" + path, {
      signal,
      ...(body === undefined
        ? {}
        : { method, body: JSON.stringify(body) }),
      headers: { "Accept-Language": lang(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new Error(i18n.t("err.offline"))
  }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : i18n.t("err.input"))
  return data
}

const FRESH = "nowe-dane"
export const announceFresh = () => window.dispatchEvent(new Event(FRESH))
/** Zmienia sie po kazdej zakonczonej zbiorce danych. */
export function useFresh() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const f = () => setN((x) => x + 1)
    window.addEventListener(FRESH, f)
    return () => window.removeEventListener(FRESH, f)
  }, [])
  return n
}

/** Pobiera dane przy kazdej zmianie adresu; poprzednie zostaja na ekranie do czasu odpowiedzi. */
export function useApi<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState("")
  const [tick, setTick] = useState(0)
  const fresh = useFresh()
  useEffect(() => {
    const c = new AbortController()
    call<T>(path, undefined, c.signal).then(
      (d) => {
        setData(d)
        setError("")
      },
      (e) => c.signal.aborted || setError(e.message)
    )
    return () => c.abort()
  }, [path, tick, fresh])
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) }
}

export const key = (x: Pick<Leg, "match" | "market" | "pick">) => `${x.match}|${x.market}|${x.pick}`

// Formaty wedlug wybranego jezyka; Intl sam zna separatory, kolejnosc i nazwy dni.
const fmt = (o: Intl.NumberFormatOptions) => (x: number) => new Intl.NumberFormat(lang(), o).format(x)
const fixed = (d: number, o: Intl.NumberFormatOptions = {}) => fmt({ minimumFractionDigits: d, maximumFractionDigits: d, ...o })
/** Liczba z najwyzej jednym miejscem po przecinku. */
export const num1 = fmt({ maximumFractionDigits: 1 })
export const odds = (x: number) => fixed(x >= 1000 ? 0 : 2)(x)
/** Kwota w zlotych: STS placi w PLN niezaleznie od jezyka. */
export const zl = (x: number) => fixed(x >= 1000 ? 0 : 2, { style: "currency", currency: "PLN" })(x)
export const chance = (p: number) => i18n.t("fmt.chance", { n: fixed(0)(1 / p) })
export const pct = (x: number) => fmt({ style: "percent", maximumFractionDigits: 0 })(x)
/** Zmiana w procentach ze znakiem: +5,6% albo −1,2%. */
export const signedPct = (x: number) => fmt({ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" })(x / 100)
export const edge = (v: number) => signedPct((v - 1) * 100)
const dt = (o: Intl.DateTimeFormatOptions) => (iso: string) => new Date(iso).toLocaleString(lang(), o)
export const when = dt({ weekday: "short", day: "numeric", month: "2-digit", hour: "2-digit", minute: "2-digit" })
export const day = dt({ day: "numeric", month: "2-digit" })
export const date = dt({ day: "numeric", month: "long", year: "numeric" })
export const time = dt({ hour: "2-digit", minute: "2-digit", second: "2-digit" })

const LEAGUES: Record<string, string> = {
  E0: "Premier League", SP1: "LaLiga", D1: "Bundesliga", I1: "Serie A", F1: "Ligue 1", POL: "Ekstraklasa",
  E1: "Championship", E2: "League One", E3: "League Two", D2: "2. Bundesliga", I2: "Serie B",
  SP2: "LaLiga 2", F2: "Ligue 2", N1: "Eredivisie",
}
/** Nazwa ligi: wlasne nazwy rozgrywek bez tlumaczenia, kraje w jezyku strony; ligi spoza listy tak, jak podaje STS. */
export const leagueName = (code: string) => LEAGUES[code] ?? i18n.t(`league.${code}`, { defaultValue: code })
const named = (group: "market" | "pick" | "style" | "src" | "step", x: string) => (i18n.t(group, { returnObjects: true }) as Record<string, string>)[x] ?? x
/** Nazwy rynkow i typow przychodza ze STS po polsku i sa identyfikatorami; tlumaczymy je tylko na ekranie. */
export const marketName = (m: string) => named("market", m)
export const pickName = (p: string) => named("pick", p)
export const styleName = (s: string) => named("style", s)
/** Zrodla i grupy poparcia z stats.py (np. "Inspiracje", "bez poparcia"). */
export const sourceName = (s: string) => named("src", s)
/** Kroki pobierania danych z collect.py, np. w liscie bledow. */
export const stepNames = (xs: string[]) => xs.map((x) => named("step", x)).join(", ")
export const MARKETS = [
  "Mecz", "Podwójna szansa", "Liczba goli", "Obie drużyny - strzelą gola",
  "1. drużyna - strzeli gola", "2. drużyna - strzeli gola", "1. drużyna - liczba goli", "2. drużyna - liczba goli",
]
export const tone = (market: string) =>
  market === "Mecz" ? "var(--m-wynik)"
  : market === "Podwójna szansa" ? "var(--m-szansa)"
  : market === "Liczba goli" ? "var(--m-gole)"
  : market.startsWith("Obie") ? "var(--m-obie)"
  : /^[12]\. drużyna/.test(market) ? "var(--m-druzyna)"
  : "var(--muted-foreground)"
