import { RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { announceFresh, call } from "@/lib/api"

/** Pozwala ruszyc zbieranie spoza przycisku (czat AI). */
const START = "odswiez-dane"
export const refreshData = () => window.dispatchEvent(new Event(START))

type Job = { running: boolean; done: number; steps: number; failed: string[] }

const start = (set: (j: Job) => void) => call<Job>("collect", {}).then(set, (e) => toast.error(e.message))

/** Uruchamia zbieranie danych w tle; mozna w tym czasie normalnie korzystac ze strony. */
export function Refresh() {
  const [job, setJob] = useState<Job>()
  const running = job?.running ?? false
  useEffect(() => {
    call<Job>("collect").then(setJob, () => {}) // zbieranie moglo ruszyc przed odswiezeniem strony
    const f = () => void start(setJob)
    window.addEventListener(START, f)
    return () => window.removeEventListener(START, f)
  }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(
      () =>
        call<Job>("collect").then(
          (j) => {
            setJob(j)
            if (j.running) return
            announceFresh()
            if (j.failed.length) toast.error(`Dane odświeżone, ale nie udało się: ${j.failed.join(", ")}`, { duration: 15000 })
            else toast.success("Dane odświeżone")
          },
          () => {}
        ),
      2000
    )
    return () => clearInterval(t)
  }, [running])
  return (
    <button disabled={running} onClick={() => start(setJob)}
      className="flex items-center gap-2 rounded-md bg-black/25 px-3 py-1.5 font-medium hover:bg-black/40 disabled:hover:bg-black/25">
      <RefreshCw className={`size-4 ${running ? "motion-safe:animate-spin" : ""}`} />
      {running ? `Pobieram dane, krok ${Math.min(job!.done + 1, job!.steps)} z ${job!.steps}` : "Odśwież dane"}
    </button>
  )
}
