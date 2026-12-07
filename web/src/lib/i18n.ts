import i18n from "i18next"
import LanguageDetector from "i18next-browser-languagedetector"
import { initReactI18next } from "react-i18next"

import en from "@/locales/en.json"
import pl from "@/locales/pl.json"
import uk from "@/locales/uk.json"

export const LANGS = { pl: "Polski", en: "English", uk: "Українська" } as const
export type Lang = keyof typeof LANGS

i18n.use(LanguageDetector).use(initReactI18next).init({
  resources: { pl: { translation: pl }, en: { translation: en }, uk: { translation: uk } },
  supportedLngs: Object.keys(LANGS),
  nonExplicitSupportedLngs: true, // en-GB -> en
  fallbackLng: "pl",
  detection: { order: ["localStorage", "navigator"], lookupLocalStorage: "jezyk", caches: ["localStorage"] },
  interpolation: { escapeValue: false }, // React sam zabezpiecza tekst
})

/** Biezacy jezyk dla Intl (formaty liczb i dat). */
export const lang = () => (i18n.resolvedLanguage ?? "pl") as Lang
const sync = () => (document.documentElement.lang = lang())
i18n.on("languageChanged", sync)
sync()

export default i18n
