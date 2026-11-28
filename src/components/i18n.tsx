"use client";

import { createContext, useCallback, useContext, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LOCALE_COOKIE, makeFormatters, makeT, type Locale, type TFunction } from "@/i18n/dictionary";
import { cn } from "@/lib/utils";

type I18nValue = {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: TFunction;
} & ReturnType<typeof makeFormatters>;

const I18nContext = createContext<I18nValue | null>(null);

/** UI-text provider. The initial locale comes from the server (cookie / Accept-Language) so SSR and the client agree. */
export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: React.ReactNode }) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [, startTransition] = useTransition();

  const setLocale = useCallback(
    (l: Locale) => {
      setLocaleState(l);
      document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = l;
      // Server components (pages) read the cookie, so re-render them in the new language.
      startTransition(() => router.refresh());
    },
    [router],
  );

  const value = useMemo<I18nValue>(() => ({ locale, setLocale, t: makeT(locale), ...makeFormatters(locale) }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(I18nContext);
  if (!v) throw new Error("useI18n must be used inside <I18nProvider>");
  return v;
}

/** Compact EN / DE segmented control. */
export function LocaleToggle({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t("locale.label")} className={cn("inline-flex h-9 items-center rounded-xl bg-segment p-0.5 text-xs font-medium", className)}>
      {(["en", "de"] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={locale === l}
          onClick={() => setLocale(l)}
          className={cn(
            "h-8 min-w-9 rounded-[10px] px-2 uppercase transition duration-150",
            locale === l ? "bg-surface text-fg shadow-card" : "text-fg-2 hover:text-fg",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
