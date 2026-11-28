"use client";

import React, { useState } from "react";
import { cn } from "@/lib/utils";
import type { AuthSession } from "./AuthLoginView";
import { useI18n } from "./i18n";
import { useTheme, type ThemeMode } from "./theme";

interface Props {
  session: AuthSession;
  onResetWorkspace: () => void;
}

export function SettingsView({ session, onResetWorkspace }: Props) {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const [resetMsg, setResetMsg] = useState(false);

  const themes: Array<{ id: ThemeMode; label: string }> = [
    { id: "light", label: t("themeLight") },
    { id: "dark", label: t("themeDark") },
    { id: "system", label: t("themeSystem") },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
          {t("settingsTitle")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("settingsSub")}</p>
      </div>

      {/* Appearance (iOS grouped inset list) */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {t("appearanceSection")}
        </h2>
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm font-medium text-[var(--text-primary)]">{t("themeLabel")}</span>
            <div className="grid grid-cols-3 rounded-xl bg-[var(--bg-track)] p-1 text-xs">
              {themes.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setMode(th.id)}
                  className={cn(
                    "h-8 rounded-[10px] px-3 font-medium transition-all",
                    mode === th.id
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {th.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Language */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {t("languageSection")}
        </h2>
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm font-medium text-[var(--text-primary)]">{t("languageLabel")}</span>
            <div className="grid grid-cols-2 rounded-xl bg-[var(--bg-track)] p-1 text-xs">
              {(["en", "de"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={cn(
                    "h-8 rounded-[10px] px-4 font-medium transition-all",
                    locale === loc
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {loc === "en" ? "English" : "Deutsch"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Profile */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {t("profileSection")}
        </h2>
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm">
          <div className="flex items-center justify-between p-4">
            <span className="text-[var(--text-secondary)]">{t("nameLabel")}</span>
            <span className="font-medium text-[var(--text-primary)]">{session.name}</span>
          </div>
          <div className="flex items-center justify-between p-4">
            <span className="text-[var(--text-secondary)]">{t("emailLabel")}</span>
            <span className="font-medium text-[var(--text-primary)]">{session.email}</span>
          </div>
          <div className="flex items-center justify-between p-4">
            <span className="text-[var(--text-secondary)]">{t("defaultPhoneLabel")}</span>
            <span className="font-mono text-xs text-[var(--text-primary)]">{session.phone}</span>
          </div>
        </div>
      </section>

      {/* Workspace */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {t("workspaceSection")}
        </h2>
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between p-4">
            <span className="text-sm font-medium text-[var(--text-primary)]">{t("clearDraftsLabel")}</span>
            <button
              type="button"
              onClick={() => {
                onResetWorkspace();
                setResetMsg(true);
                setTimeout(() => setResetMsg(false), 2500);
              }}
              className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {t("clearDraftsBtn")}
            </button>
          </div>
          {resetMsg && (
            <p
              className="border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs font-medium"
              style={{ backgroundColor: "var(--status-success-bg)", color: "var(--status-success-fg)" }}
            >
              {t("resetDone")}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
