import { useSyncExternalStore } from "react"

/** Filtry i sortowanie zakladek w jednym miejscu: widzi je i zmienia takze czat AI. Nazwy pol zna tez `VIEWS` w ai.py. */
export const VIEWS = {
  kursy: { text: "", league: "all", market: "all", p: "", ps: "", value: "", lo: "1,3", hi: "4", sort: "value", desc: true },
  inspiracje: { count: "", text: "", market: "all", value: "", lo: "", hi: "", min: 100, all: false, sort: "count", desc: true },
  kupony: { state: "all", mode: "all", style: "all", text: "", sort: "ts", desc: true },
  symulator: { state: "all", mode: "all", style: "all", text: "", sort: "ts", desc: true },
}
export type Views = typeof VIEWS
export type ViewTab = keyof Views

let views: Views = VIEWS
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

export const isViewTab = (tab: string): tab is ViewTab => tab in VIEWS
export const getView = (tab: ViewTab) => views[tab]
export function setView<T extends ViewTab>(tab: T, x: Partial<Views[T]>) {
  views = { ...views, [tab]: { ...views[tab], ...x } }
  listeners.forEach((f) => f())
}
export const useView = <T extends ViewTab>(tab: T) => useSyncExternalStore(subscribe, () => views[tab])

/** Widok od AI: pominiete pola wracaja do domyslnych, a liczby do pol tekstowych wpisujemy z przecinkiem. */
export function replaceView(tab: ViewTab, x: Record<string, unknown>) {
  const start: Record<string, unknown> = VIEWS[tab]
  const known = Object.entries(x).filter(([k]) => k in start)
  setView(tab, { ...VIEWS[tab], ...Object.fromEntries(known.map(([k, v]) => [k, typeof start[k] === "string" ? String(v).replace(/^(-?\d+)\.(\d+)$/, "$1,$2") : v])) })
}

// przycisk czyszczenia nie rusza sortowania ani wyboru kuponow Inspiracji
const KEEP = ["sort", "desc", "min", "all"]
const filters = (v: object) => JSON.stringify(Object.entries(v).filter(([k]) => !KEEP.includes(k)))
export const isFiltered = (tab: ViewTab) => filters(views[tab]) !== filters(VIEWS[tab])
export const clearFilters = (tab: ViewTab) => setView(tab, Object.fromEntries(Object.entries(VIEWS[tab]).filter(([k]) => !KEEP.includes(k))))
