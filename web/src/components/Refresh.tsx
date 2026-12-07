import { RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { announceFresh, call, stepNames } from "@/lib/api"
import i18n from "@/lib/i18n"

/** Pozwala ruszyc zbieranie spoza przycisku (czat AI). */
const START = "odswiez-dane"
export const refreshData = () => window.dispatchEvent(new Event(START))

type Job = { running: boolean; done: number; steps: number; failed: string[] }

const start = (set: (j: Job) => void) => call<Job>("zbiorka", {}).then(set, (e) => toast.error(e.message))

/** Uruchamia zbieranie danych w tle; mozna w tym czasie normalnie korzystac ze strony. */
export function Refresh() {
  const { t } = useTranslation()
  const [job, setJob] = useState<Job>()
  const running = job?.running ?? false
  useEffect(() => {
    call<Job>("zbiorka").then(setJob, () => {}) // zbieranie moglo ruszyc przed odswiezeniem strony
    const f = () => void start(setJob)
    window.addEventListener(START, f)
    return () => window.removeEventListener(START, f)
  }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(
      () =>
        call<Job>("zbiorka").then(
          (j) => {
            setJob(j)
            if (j.running) return
            announceFresh()
            if (j.failed.length) toast.error(i18n.t("refresh.partial", { list: stepNames(j.failed) }), { duration: 15000 })
            else toast.success(i18n.t("refresh.done"))
          },
          () => {}
        ),
      2000
    )
    return () => clearInterval(t)
  }, [running])
  return (
    <button disabled={running} onClick={() => start(setJob)}
      className="flex min-h-11 items-center gap-2 rounded-md bg-black/25 px-3 py-1.5 sm:min-h-0 font-medium hover:bg-black/40 disabled:hover:bg-black/25">
      <RefreshCw className={`size-4 ${running ? "motion-safe:animate-spin" : ""}`} />
      {running ? t("refresh.running", { n: Math.min(job!.done + 1, job!.steps), of: job!.steps }) : <span className="max-sm:sr-only">{t("refresh.button")}</span>}
    </button>
  )
}
