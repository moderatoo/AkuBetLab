import { ExternalLink } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Note, Title } from "@/components/bits"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { date, useApi } from "@/lib/api"
import i18n, { lang } from "@/lib/i18n"
import type pl from "@/locales/pl.json"

const SECTIONS = ["projekt", "start", "sts", "uruchamianie", "czat", "zakladki", "droga", "zrodla", "typy", "slowa", "pliki", "zmiany", "licencja"] as const
const LINKS = ["https://www.sts.pl", "https://www.sts.pl/strefa-inspiracji/lobby", "https://www.football-data.co.uk/",
  "https://www.prosoccer.gr/en/football/predictions/", "https://www.zulubet.com/", "https://www.statarea.com/predictions"]
const List = ({ items, ordered }: { items: string[]; ordered?: boolean }) => {
  const Tag = ordered ? "ol" : "ul"
  return <Tag className={`max-w-[70ch] space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>{items.map((x) => <li key={x}>{x}</li>)}</Tag>
}

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4">
      <h3 className="mb-2 font-heading text-xl font-bold">{title}</h3>
      {children}
    </section>
  )
}

const Terms = ({ rows }: { rows: string[][] }) => (
  <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[11rem_1fr] sm:gap-y-2">
    {rows.map(([a, b]) => (
      <div key={a} className="contents"><dt className="font-semibold">{a}</dt><dd className="mb-2 max-w-[70ch] sm:mb-0">{b}</dd></div>
    ))}
  </dl>
)

function Changes() {
  const { data, error } = useApi<{ version: string | null; day: string; text: string }[]>("changes")
  if (error) return <Note error>{error}</Note>
  const groups = [...new Set(data?.map((x) => `${x.version ?? ""}|${x.day}`))].map((g) => g.split("|"))
  return groups.map(([v, d], i) => (
    <div key={v + d} className="mb-4">
      {v && v !== groups[i - 1]?.[0] && <h3 className="mb-2 font-heading text-xl font-bold">{i18n.t("help.version", { v })}</h3>}
      <h4 className="font-semibold">{date(d)}</h4>
      <ul className="mt-1 max-w-[75ch] list-disc space-y-1 pl-5">
        {data!.filter((x) => x.day === d && (x.version ?? "") === v).map((x) => <li key={x.text} className="first-letter:uppercase">{x.text}</li>)}
      </ul>
    </div>
  ))
}

const Coffee = ({ text, className = "" }: { text: string; className?: string }) => (
  <p className={`max-w-[70ch] ${className}`}>☕ {text}{" "}
    <a href="https://buymeacoffee.com/moderato" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline underline-offset-2">
      buymeacoffee.com/moderato<ExternalLink className="size-3.5" aria-hidden /></a></p>
)

export function Help() {
  const { t } = useTranslation()
  const h = t("help", { returnObjects: true }) as unknown as (typeof pl)["help"] // ten sam ksztalt w kazdym jezyku
  return (
    <section>
      <Title hint={h.hint}>{t("tab.pomoc")}</Title>
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[12rem_minmax(0,1fr)]">
        {/* kropka stoi przed kazdym linkiem, a ta z poczatku wiersza chowa sie za lewa krawedzia */}
        <div className="overflow-hidden lg:sticky lg:top-4 lg:overflow-visible">
          <nav aria-label={h.toc} className="-ml-6 flex flex-wrap gap-y-1 lg:ml-0 lg:flex-col">
            {SECTIONS.map((id) => <a key={id} href={`#${id}`} className="rounded-sm font-medium text-primary underline-offset-4 hover:underline before:inline-block before:w-6 before:text-center before:text-muted-foreground/50 before:content-['•'] lg:before:hidden">{h.titles[id]}</a>)}
          </nav>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-9">
          <Part id="projekt" title={h.titles.projekt}>
            <Coffee text={h.about.coffeeText} className="mb-3" />
            <p className="max-w-[70ch]">{h.about.intro}</p>
            <div className="mt-2"><List items={h.about.does} /></div>
            <p className="mt-2 max-w-[70ch]">{h.about.limits}</p>
            <div role="note" className="mt-4 max-w-[70ch] rounded-lg border-2 border-destructive/60 bg-destructive/10 p-4">
              <p className="mb-2 font-heading text-lg font-bold">⚠ {h.about.warn_title}</p>
              <List items={h.about.warn} />
            </div>
          </Part>
          <Part id="sts" title={h.titles.sts}>
            <p className="max-w-[70ch]">{h.sts.intro}</p>
            <div className="mt-2"><List ordered items={h.sts.steps} /></div>
            <p className="mt-2 max-w-[70ch]">{h.sts.login}</p>
            <p className="mt-2 max-w-[70ch] text-muted-foreground">{h.sts.limits}</p>
          </Part>
          <Part id="start" title={h.titles.start}><List ordered items={h.start} /></Part>
          <Part id="uruchamianie" title={h.titles.uruchamianie}><List ordered items={h.run} /></Part>
          <Part id="czat" title={h.titles.czat}>
            <p className="max-w-[70ch]">{h.chat.intro}</p>
            <div className="mt-2"><List items={h.chat.examples} /></div>
            <p className="mt-2 max-w-[70ch]">{h.chat.local}</p>
            <p className="mt-2 max-w-[70ch]">{h.chat.limits}</p>
          </Part>
          <Part id="zakladki" title={h.titles.zakladki}><Terms rows={h.tabs} /></Part>
          <Part id="droga" title={h.titles.droga}>
            <ol className="max-w-[70ch] list-decimal space-y-1 pl-5">
              {h.flow.map(([a, b]) => <li key={a}><b>{a}.</b> {b}</li>)}
            </ol>
          </Part>
          <Part id="zrodla" title={h.titles.zrodla}>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table className="text-base">
                <TableHeader><TableRow>{h.sources.head.map((x) => <TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {h.sources.rows.map(([a, b, c], i) => (
                    <TableRow key={a}>
                      <TableCell className="align-top font-medium">
                        <a href={LINKS[i]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm text-primary underline underline-offset-2">
                          {a} <ExternalLink className="size-3.5" aria-label={t("chat.newTab")} />
                        </a>
                      </TableCell>
                      <TableCell className="min-w-44 align-top whitespace-normal">{b}</TableCell>
                      <TableCell className="min-w-64 align-top whitespace-normal">{c}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="mt-2 max-w-[70ch] text-muted-foreground">{h.sources.note}</p>
          </Part>
          <Part id="typy" title={h.titles.typy}>
            <p className="max-w-[70ch]">{h.picks.intro}</p>
            <div className="my-2"><List items={h.picks.rules} /></div>
            <p className="max-w-[70ch]">{h.picks.outro}</p>
          </Part>
          <Part id="slowa" title={h.titles.slowa}><Terms rows={h.words} /></Part>
          <Part id="pliki" title={h.titles.pliki}><Terms rows={h.files} /></Part>
          <Part id="zmiany" title={h.titles.zmiany}>
            {lang() !== "pl" && <p className="mb-3 text-muted-foreground">{h.changesPl}</p>}
            <Changes />
          </Part>
          <Part id="licencja" title={h.titles.licencja}>
            <p className="max-w-[70ch]">{h.about.license}</p>
            <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4">
              <dt className="font-semibold">{h.about.author}</dt><dd>Michał Żochowski</dd>
              <dt className="font-semibold">{h.about.contact}</dt>
              <dd><a href="mailto:moderatoo@wp.pl" className="rounded-sm text-primary underline underline-offset-2">moderatoo@wp.pl</a></dd>
            </dl>
            <Coffee text={h.about.coffeeText} className="mt-4" />
          </Part>
        </div>
      </div>
    </section>
  )
}
