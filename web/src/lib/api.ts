import { useCallback, useEffect, useState } from "react"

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
  strefa: number
  za: string[]
  przeciw: string[]
  zulu: number | null
  ts: string | null
}
export type Summary = { odds: number; p: number; win: number; avg: number }
export type Priced = Summary & { picks: Leg[] }
export type Proposal = { style: string; picks: Leg[] }
export type StrefaRow = Omit<Leg, "p" | "ps" | "value" | "src" | "strefa" | "za" | "przeciw" | "zulu" | "ts"> & { count: number; ours: Leg | null }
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
        : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new Error("Program nie odpowiada. Uruchom ponownie „AkuBetLab”.")
  }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Sprawdź wpisane wartości. Najniższa stawka to 2 zł.")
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

const nf = (digits: number) => new Intl.NumberFormat("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits })
const two = nf(2)
const one = nf(1)
const zero = nf(0)
export const odds = (x: number) => (x >= 1000 ? zero : two).format(x)
export const zl = (x: number) => `${(x >= 1000 ? zero : two).format(x)} zł`
export const chance = (p: number) => `1 na ${zero.format(1 / p)}`
export const pct = (x: number) => `${zero.format(x * 100)}%`
export const edge = (v: number) => `${v >= 1 ? "+" : "−"}${one.format(Math.abs(v - 1) * 100)}%`
export const when = (iso: string) =>
  new Date(iso).toLocaleString("pl-PL", { weekday: "short", day: "numeric", month: "2-digit", hour: "2-digit", minute: "2-digit" })

export const LEAGUES: Record<string, string> = {
  E0: "Premier League", SP1: "LaLiga", D1: "Bundesliga", I1: "Serie A", F1: "Ligue 1", POL: "Ekstraklasa",
  E1: "Championship", E2: "League One", E3: "League Two", SC0: "Szkocja", D2: "2. Bundesliga", I2: "Serie B",
  SP2: "LaLiga 2", F2: "Ligue 2", N1: "Eredivisie", B1: "Belgia", P1: "Portugalia", T1: "Turcja", G1: "Grecja",
}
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
export const STYLES: Record<string, string> = {
  rozsadny: "rozsądny", odwazny: "odważny", wlasny: "własny", "rozsadny bez zrodel": "rozsądny bez źródeł",
  "odwazny bez zrodel": "odważny bez źródeł", "tasiemiec bez zrodel": "tasiemiec bez źródeł", "popularne w strefie": "popularne w Strefie",
}
