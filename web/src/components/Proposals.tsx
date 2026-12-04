import { X } from "lucide-react"
import { useState } from "react"

import { Market, Note, Title, OddsTip } from "@/components/bits"
import { PlayButtons, StakeInput, usePrice, type Mode } from "@/components/play"
import { chance, key, odds, pct, useApi, when, zl, type Leg, type Proposal } from "@/lib/api"

const NAMES: Record<string, [string, string]> = {
  rozsadny: ["Rozsądny", "Najpewniejsze typy, najkrótszy kupon."],
  odwazny: ["Odważny", "Ta sama lista, kilka typów dalej."],
  tasiemiec: ["Tasiemiec", "Wszystko, co ma zgodę źródeł."],
}

const reason = (x: Leg) =>
  [
    `z kursów ${pct(x.p)}`,
    x.za.includes("ProSoccer") && x.ps !== null && `ProSoccer ${pct(x.ps)}`,
    x.za.includes("Strefa") && `kupony ze Strefy: ${x.strefa}`,
    x.za.includes("cena") && "STS płaci więcej niż rynek",
  ]
    .filter(Boolean)
    .join(", ")

const against = (x: Leg) =>
  x.przeciw
    .map((s) =>
      s === "Zulubet" && x.zulu !== null ? `Zulubet daje tylko ${pct(x.zulu)}`
      : s === "ProSoccer" && x.ps !== null ? `ProSoccer daje tylko ${pct(x.ps)}`
      : s === "Strefa" ? "gracze ze Strefy częściej stawiają odwrotnie" : s)
    .join(", ")

function Rejected() {
  const { data, error } = useApi<Leg[]>("rejected")
  if (error) return <div className="mt-5"><Note error>{error}</Note></div>
  if (!data?.length) return null
  return (
    <details className="mt-5 rounded-lg border bg-card">
      <summary className="cursor-pointer rounded-lg p-4 font-medium">Odrzucone przez sprzeciw źródła: {data.length}</summary>
      <ul className="divide-y border-t px-4">
        {data.map((x) => (
          <li key={key(x)} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <span className="font-medium">{x.name}</span>
            <Market {...x} />
            <span className="text-sm text-muted-foreground">{when(x.kickoff)}, z kursów {pct(x.p)}</span>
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
  const [removed, setRemoved] = useState<string[]>([])
  const picks = proposal.picks.filter((x) => !removed.includes(key(x)))
  const { priced, error, body, ready, check } = usePrice(picks, stake)
  const [name, about] = NAMES[proposal.style] ?? [proposal.style, ""]
  return (
    <article className="rounded-lg border bg-card">
      <header className="border-b p-4">
        <h3 className="font-heading text-xl font-bold">{name}</h3>
        <p className="text-muted-foreground">{about}</p>
        {!picks.length ? <p className="mt-2">Usunięto wszystkie typy.</p> : error ? (
          <p role="alert" className="mt-2 text-destructive">{error}</p>
        ) : priced && (
          <>
            <div className="mt-2 font-heading text-3xl font-bold text-primary">szansa {chance(priced.p)}</div>
            <p className="mb-3">
              Zdarzeń: {priced.picks.length}, kurs {odds(priced.odds)}, wygrana <b>{zl(priced.win)}</b>. Średnio wraca {zl(priced.avg)}.
            </p>
          </>
        )}
        {/* po usunieciu typu to juz wlasny kupon, inaczej psulby porownanie strategii */}
        <PlayButtons check={check} body={body} ready={ready && picks.length > 0} style={removed.length ? "wlasny" : proposal.style} played={played} />
        {removed.length > 0 && (
          <button onClick={() => setRemoved([])} className="mt-3 rounded-sm text-sm font-medium underline underline-offset-2">
            Przywróć usunięte ({removed.length})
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
            <OddsTip ts={x.ts}><span tabIndex={0} className="rounded-sm font-heading text-lg font-bold">{odds(x.odds)}</span></OddsTip>
            <button onClick={() => setRemoved([...removed, key(x)])} aria-label={`Usuń z propozycji: ${x.name}`}
              className="rounded-sm p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive">
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </article>
  )
}

export function Proposals({ stake, setStake, played }: Props) {
  const { data, error } = useApi<Proposal[]>("proposals")
  return (
    <section>
      <Title hint="Na listę wchodzi typ z szansą od 60% i kursem od 1,30, który popierają co najmniej dwa źródła i żadne się nie sprzeciwia. Zulubet może tylko odrzucić typ, a publikuje prognozy dopiero około dnia meczu. Newsów i składów jeszcze nie sprawdzamy.">
        Propozycje AKO
      </Title>
      <div className="mb-4 w-fit"><StakeInput id="stawka-ako" stake={stake} setStake={setStake} className="bg-card" /></div>
      {error ? <Note error>{error}</Note> : !data ? <Note>Zbieram głosy źródeł…</Note> : !data.length ? (
        <Note>Za mało typów ze zgodą źródeł. Brakuje pewnie kuponów graczy. Pobiera je automat (zakładka Automaty), a na Macu i Linuksie przycisk „Odśwież dane”.</Note>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
          {data.map((c) => <Card key={c.style} proposal={c} stake={stake} played={played} />)}
        </div>
      )}
      <Rejected />
    </section>
  )
}
