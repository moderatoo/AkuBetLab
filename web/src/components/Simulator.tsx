import { useState } from "react"

import { Note, Title } from "@/components/bits"
import { CouponList } from "@/components/Coupons"
import { day, num1, pct, styleName, useApi, zl, type Coupon, type Strategy } from "@/lib/api"
import i18n from "@/lib/i18n"

const W = 320, H = 130, L = 40, R = 8, T = 8, B = 8
const signed = (x: number) => `${x > 0.004 ? "+" : x < -0.004 ? "−" : ""}${zl(Math.abs(x))}`
const count = num1

/** Bilans po kolejnych kuponach; przerywana linia to wynik oczekiwany z wyliczonych szans. */
function Chart({ s, lo, hi }: { s: Strategy; lo: number; hi: number }) {
  const [at, setAt] = useState<number>()
  const pts = [{ ts: "", balance: 0, expected: 0 }, ...s.points]
  const x = (i: number) => L + (i / (pts.length - 1)) * (W - L - R)
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B)
  const path = (k: "balance" | "expected") => pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p[k])}`).join("")
  const move = (i: number) => setAt(Math.max(1, Math.min(pts.length - 1, i)))
  const p = at ? pts[at] : undefined
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y rounded-sm" tabIndex={0} role="img"
        aria-label={i18n.t("sim.chartLabel", { name: styleName(s.style), balance: signed(pts.at(-1)!.balance), expected: signed(pts.at(-1)!.expected), n: s.points.length })}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          move(Math.round(((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (pts.length - 1)))
        }}
        onPointerLeave={() => setAt(undefined)} onBlur={() => setAt(undefined)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          move((at ?? pts.length) + (e.key === "ArrowLeft" ? -1 : 1))
        }}>
        {[...new Set([hi, 0, lo])].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-muted-foreground/60" : "stroke-border"} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">{v}</text>
          </g>
        ))}
        {at && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} className="stroke-muted-foreground" />}
        <path d={path("expected")} fill="none" strokeWidth={2} strokeDasharray="4 4" className="stroke-muted-foreground" />
        <path d={path("balance")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-offline" />
        <circle cx={x(at ?? pts.length - 1)} cy={y((p ?? pts.at(-1)!).balance)} r={4} strokeWidth={2} className="fill-offline stroke-card" />
      </svg>
      <p className="min-h-10 text-sm text-muted-foreground">
        {p ? i18n.t("sim.point", { n: at, day: day(p.ts), balance: signed(p.balance), expected: signed(p.expected) }) : ""}
      </p>
    </div>
  )
}

export function Card({ s, lo, hi }: { s: Strategy; lo: number; hi: number }) {
  const end = s.points.at(-1)
  const name = styleName(s.style)
  const t = i18n.t
  return (
    <article className="rounded-lg border bg-card p-4">
      <h3 className="font-heading text-lg font-bold first-letter:uppercase">{name}</h3>
      {end ? (
        <>
          <p className="mb-2 font-heading text-2xl font-bold">{signed(end.balance)}</p>
          <Chart s={s} lo={lo} hi={hi} />
        </>
      ) : <p className="my-2 text-muted-foreground">{t("sim.waiting")}</p>}
      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 text-sm">
        <dt>{t("sim.settled")}</dt><dd className="text-right">{t("coupons.of", { n: s.settled, of: s.coupons })}</dd>
        {s.settled > 0 && <><dt>{t("sim.won")}</dt><dd className="text-right"><b>{s.won}</b>, {t("sim.expected", { x: count(s.won_expected) })}</dd></>}
        {s.legs > 0 && <><dt>{t("sim.legs")}</dt><dd className="text-right"><b>{pct(s.legs_hit / s.legs)}</b> {t("sim.ofLegs", { n: s.legs })}, {t("sim.expected", { x: pct(s.legs_expected / s.legs) })}</dd></>}
      </dl>
    </article>
  )
}

/** Wspolna skala, zeby wykresy dalo sie porownac. */
export function scale(data?: Strategy[]) {
  const values = data?.flatMap((s) => s.points.flatMap((p) => [p.balance, p.expected])) ?? []
  const step = 10 ** Math.max(1, Math.floor(Math.log10(Math.max(1, ...values.map(Math.abs)))))
  const hi = Math.ceil(Math.max(0, ...values) / step) * step, lo = Math.min(Math.floor(Math.min(0, ...values) / step) * step, hi - step)
  return { values, lo, hi }
}

export const Legend = () => (
  <p className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
    <span className="flex items-center gap-2"><svg width="24" height="4" aria-hidden><line x2="24" y1="2" y2="2" strokeWidth="2" className="stroke-offline" /></svg>{i18n.t("sim.legendBalance")}</span>
    <span className="flex items-center gap-2"><svg width="24" height="4" aria-hidden><line x2="24" y1="2" y2="2" strokeWidth="2" strokeDasharray="4 4" className="stroke-muted-foreground" /></svg>{i18n.t("sim.legendExpected")}</span>
  </p>
)

export function Simulator() {
  const { data, error, reload } = useApi<Strategy[]>("simulator")
  const list = useApi<Coupon[]>("coupons?simulator=true")
  const { values, lo, hi } = scale(data)
  const t = i18n.t
  return (
    <section>
      <Title hint={t("sim.hint")}>{t("tab.symulator")}</Title>
      {error ? <Note error>{error}</Note> : !data ? <Note>{t("sim.loading")}</Note> : !data.length ? (
        <Note>{t("sim.empty")}</Note>
      ) : (
        <>
          {values.length > 0 && <Legend />}
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.map((s) => <Card key={s.style} s={s} lo={lo} hi={hi} />)}
          </div>
          <h3 className="mt-6 mb-3 font-heading text-xl font-bold">{t("sim.coupons")}</h3>
          {list.error && <Note error>{list.error}</Note>}
          {list.data && <CouponList tab="symulator" all={list.data} reload={() => {
            reload()
            list.reload()
          }} />}
        </>
      )}
    </section>
  )
}
