import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, isLocale, makeFormatters, makeT, type Locale } from "./dictionary";

/** Locale for server components: the `locale` cookie set by the EN/DE toggle, else the browser's language. */
export async function getLocale(): Promise<Locale> {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  const accept = (await headers()).get("accept-language") ?? "";
  return accept.trim().toLowerCase().startsWith("de") ? "de" : "en";
}

export async function getI18n() {
  const locale = await getLocale();
  return { locale, t: makeT(locale), ...makeFormatters(locale) };
}
