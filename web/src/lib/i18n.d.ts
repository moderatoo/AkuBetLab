import "i18next"
import type pl from "@/locales/pl.json"

// klucze sprawdza TypeScript: literowka w t("...") nie przejdzie budowania
declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof pl }
  }
}
