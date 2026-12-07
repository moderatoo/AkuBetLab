import { X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Market, Note, Title, OddsTip } from "@/components/bits"
import { PlayButtons, StakeInput, usePrice, type Mode } from "@/components/play"
import { chance, key, odds, pct, useApi, when, zl, type Leg, type Proposal } from "@/lib/api"
import i18n from "@/lib/i18n"

const STYLES = ["rozsadny", "odwazny", "tasiemiec"] as const
const known = (s: string): s is (typeof STYLES)[number] => (STYLES as readonly string[]).includes(s)

const reason = (x: Leg) =>
  [
    i18n.t("ako.fromOdds", { p: pct(x.p) }),
    x.za.includes("ProSoccer") && x.ps !== null && `ProSoccer ${pct(x.ps)}`,
    x.za.includes("Inspiracje") && i18n.t("ako.inspiracje", { n: x.inspiracje }),
    x.za.includes("cena") && i18n.t("ako.value"),
  ]
    .filter(Boolean)
    .join(", ")

const against = (x: Leg) =>
  x.przeciw
    .map((s) =>
      s === "Zulubet" && x.zulu !== null ? i18n.t("ako.only", { src: s, p: pct(x.zulu) })
      : s === "ProSoccer" && x.ps !== null ? i18n.t("ako.only", { src: s, p: pct(x.ps) })
      : s === "Inspiracje" ? i18n.t("ako.inspiracjeAgainst") : s)
    .join(", ")

function Rejected() {
  const { t } = useTranslation()
  const { data, error } = useApi<Leg[]>("rejected")
  if (error) return <div className="mt-5"><Note error>{error}</Note></div>
  if (!data?.length) return null
  return (
    <details className="mt-5 rounded-lg border bg-card">
      <summary className="cursor-pointer rounded-lg p-4 font-medium">{t("ako.rejected", { n: data.length })}</summary>
      <ul className="divide-y border-t px-4">
        {data.map((x) => (
          <li key={key(x)} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <span className="font-medium">{x.name}</span>
            <Market {...x} />
            <span className="text-sm text-muted-foreground">{when(x.kickoff)}, {t("ako.fromOdds", { p: pct(x.p) })}</span>
            <span className="text-sm text-destructive">{against(x)}</span>
            <b className="ml-auto font-heading text-lg">{odds(x.odds)}</b>
          </li>
        ))}
      </ul>
    </details>
  )
}

type Props = { stake: string; setStake: (s: string) => void; played: (mode: Mode, id: number) => void }

function Card({ proposal, stake, played }: { proposal: Proposal; stake: string; played: Props["played"] }) {
  const { t } = useTranslation()
  const [removed, setRemoved] = useState<string[]>([])
  const picks = proposal.picks.filter((x) => !removed.includes(key(x)))
  const { priced, error, body, ready, check } = usePrice(picks, stake)
  const [name, about] = known(proposal.style) ? [t(`ako.style.${proposal.style}`), t(`ako.about.${proposal.style}`)] : [proposal.style, ""]
  return (
    <article className="rounded-lg border bg-card">
      <header className="border-b p-4">
        <h3 className="font-heading text-xl font-bold">{name}</h3>
        <p className="text-muted-foreground">{about}</p>
        {!picks.length ? <p className="mt-2">{t("ako.allRemoved")}</p> : error ? (
          <p role="alert" className="mt-2 text-destructive">{error}</p>
        ) : priced && (
          <>
            <div className="mt-2 font-heading text-3xl font-bold text-primary">{t("coupons.chance", { chance: chance(priced.p) })}</div>
            <p className="mb-3">
              {t("coupons.picks", { n: priced.picks.length, odds: odds(priced.odds) })}, {t("ako.win")} <b>{zl(priced.win)}</b>. {t("ako.avg", { avg: zl(priced.avg) })}
            </p>
          </>
        )}
        {/* po usunieciu typu to juz wlasny kupon, inaczej psulby porownanie strategii */}
        <PlayButtons check={check} body={body} ready={ready && picks.length > 0} style={removed.length ? "wlasny" : proposal.style} played={played} />
        {removed.length > 0 && (
          <button onClick={() => setRemoved([])} className="mt-3 rounded-sm text-sm font-medium underline underline-offset-2">
            {t("ako.restore", { n: removed.length })}
          </button>
        )}
      </header>
      <ul className="divide-y pr-2 pl-4">
        {picks.map((x) => (
          <li key={key(x)} className="flex items-center gap-2 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium" title={x.name}>{x.name}</div>
              <div className="my-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><Market {...x} />{when(x.kickoff)}</div>
              <div className="text-sm">{reason(x)}</div>
            </div>
            <OddsTip leg={x}><span tabIndex={0} className="rounded-sm font-heading text-lg font-bold">{odds(x.odds)}</span></OddsTip>
            <button onClick={() => setRemoved([...removed, key(x)])} aria-label={t("ako.removeLabel", { name: x.name })}
              className="rounded-sm p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive">
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </article>
  )
}

/** Pusta lista: pokazuje, czego brakuje, zamiast zgadywac. */
function Why() {
  const { t } = useTranslation()
  const { data } = useApi<{ candidates: number; one: number; ready: number; prosoccer: number; need: number }>("proposals/why")
  return (
    <Note>
      {t("ako.empty")}
      {data && <> {t("ako.why", { count: data.candidates, p: pct(0.6), odds: odds(1.3) })} {t("ako.whyVotes", { one: data.one, ready: data.ready, need: data.need })}{" "}
        {t("ako.whyProsoccer", { n: data.prosoccer, of: data.candidates })}</>}
    </Note>
  )
}

export function Proposals({ stake, setStake, played }: Props) {
  const { t } = useTranslation()
  const { data, error } = useApi<Proposal[]>("proposals")
  return (
    <section>
      <Title hint={t("ako.hint", { p: pct(0.6), odds: odds(1.3) })} sources={["sts", "rynek", "prosoccer", "inspiracje", "zulubet"]}>{t("ako.title")}</Title>
      <div className="mb-4 w-fit"><StakeInput id="stawka-ako" stake={stake} setStake={setStake} className="bg-card" /></div>
      {error ? <Note error>{error}</Note> : !data ? <Note>{t("ako.loading")}</Note> : !data.length ? (
        <Why />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
          {data.map((c) => <Card key={c.style} proposal={c} stake={stake} played={played} />)}
        </div>
      )}
      <Rejected />
    </section>
  )
}
