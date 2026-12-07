import { toast } from "sonner"

import { call } from "@/lib/api"
import i18n from "@/lib/i18n"

type Pick = { match: string; market: string; pick: string }

/** Program otwiera STS w osobnym oknie przegladarki i wpisuje tam kupon; zaklad stawia uzytkownik. */
export async function openSts(picks: Pick[], stake: number): Promise<boolean> {
  try {
    await call("sts", { picks, stake })
    toast.info(i18n.t("sts.opened"), { duration: 15000 })
    return true
  } catch (e) {
    toast.error((e as Error).message)
    return false
  }
}
