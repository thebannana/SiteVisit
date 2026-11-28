"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AuthSession } from "./AuthLoginView";
import { useI18n, type TranslationKeys } from "./i18n";
import { useTheme } from "./theme";

export type AppView = "dashboard" | "import" | "history" | "analytics" | "settings" | "preview";

interface AppShellProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  session: AuthSession;
  onLogout: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: Exclude<AppView, "preview">; labelKey: TranslationKeys; Icon: typeof LayoutDashboard }> = [
  { id: "dashboard", labelKey: "navDashboard", Icon: LayoutDashboard },
  { id: "import", labelKey: "navImport", Icon: PlusCircle },
  { id: "history", labelKey: "navHistory", Icon: Clock },
  { id: "analytics", labelKey: "navAnalytics", Icon: BarChart3 },
  { id: "settings", labelKey: "navSettings", Icon: Settings },
];

export function AppShell({
  activeView,
  onNavigate,
  session,
  onLogout,
  searchQuery,
  onSearchChange,
  children,
}: AppShellProps) {
  const { t, locale, setLocale } = useI18n();
  const { resolved, toggle: toggleTheme } = useTheme();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  // "/" keyboard shortcut focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "Escape") {
        setDrawerOpen(false);
        setNotifOpen(false);
        setMobileSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Body scroll lock when mobile drawer is open
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawerRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  const initials = session.name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "RC";

  const currentNav = activeView === "preview" ? "history" : activeView;

  const handleNavClick = (id: Exclude<AppView, "preview">) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop (256px) & Tablet (72px icon rail) Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:flex sm:w-[72px] lg:w-64">
        <div className="flex h-16 items-center gap-3 px-4 lg:px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">{t("brand")}</p>
            <p className="truncate text-[11px] text-[var(--text-secondary)]">{t("brandSub")}</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-2.5 py-3 lg:px-3" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
            const active = currentNav === id;
            const label = t(labelKey);
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavClick(id)}
                title={label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-mono flex h-10 w-full items-center justify-center gap-3 rounded-xl px-2.5 text-sm transition-colors lg:justify-start lg:px-3",
                  active
                    ? "bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon
                  className={cn("h-[18px] w-[18px] shrink-0", active ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]")}
                  strokeWidth={1.75}
                />
                <span className="hidden truncate lg:inline">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-2.5 lg:p-3">
          <div className="flex items-center justify-center gap-3 rounded-xl px-2 py-2 lg:justify-start">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] ring-1 ring-[var(--border-subtle)]">
              {initials}
            </div>
            <div className="hidden min-w-0 flex-1 lg:block">
              <p className="truncate text-xs font-medium text-[var(--text-primary)]">{session.name}</p>
              <p className="truncate text-[11px] text-[var(--text-secondary)]">{session.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title={t("logout")}
              aria-label={t("logout")}
              className="focus-mono hidden h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:flex"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Off-Canvas Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            ref={drawerRef}
            tabIndex={-1}
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl focus:outline-none"
          >
            <div
              className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4 backdrop-blur-xl"
              style={{ backgroundColor: "var(--bar-translucent)" }}
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span className="text-sm font-semibold">{t("brand")}</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-1 p-3" aria-label="Mobile navigation">
              {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
                const active = currentNav === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleNavClick(id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm transition-colors",
                      active
                        ? "bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    <span>{t(labelKey)}</span>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-[var(--border-subtle)] p-3">
              <div className="mb-2 flex items-center gap-3 px-2 py-1.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-xs font-semibold">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{session.name}</p>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">{session.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onLogout();
                }}
                className="flex h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <LogOut className="h-4 w-4" /> {t("logout")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-h-screen flex-col sm:pl-[72px] lg:pl-64">
        {/* Sticky Translucent Top Bar */}
        <header
          className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[var(--border-subtle)] px-4 backdrop-blur-xl sm:h-16 sm:px-6"
          style={{ backgroundColor: "var(--bar-translucent)" }}
        >
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] sm:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          <span className="text-sm font-semibold tracking-tight sm:hidden">{t("brand")}</span>

          {/* Desktop/Tablet Search */}
          <div className="relative hidden max-w-sm flex-1 sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              ref={searchRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                if (activeView !== "history" && e.target.value.trim()) {
                  onNavigate("history");
                }
              }}
              placeholder={t("searchPlaceholder")}
              className="focus-mono h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pl-9 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-tertiary)]">
              {t("shortcutHint")}
            </kbd>
          </div>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            {/* Mobile expandable search trigger */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label={t("searchPlaceholder")}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] sm:hidden"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Language toggle */}
            <div className="flex rounded-full bg-[var(--bg-track)] p-0.5 text-xs">
              {(["en", "de"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={cn(
                    "rounded-full px-2 py-1 font-medium uppercase transition-all",
                    locale === loc
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {loc}
                </button>
              ))}
            </div>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="focus-mono flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {resolved === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={t("notifications")}
                className="focus-mono relative flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-4 w-4" />
                <span className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[var(--text-primary)]" />
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs shadow-lg">
                  <p className="font-semibold text-[var(--text-primary)]">{t("notifications")}</p>
                  <p className="mt-1 text-[var(--text-secondary)]">{t("noNotifications")}</p>
                </div>
              )}
            </div>

            {/* Avatar */}
            <div className="flex items-center gap-2 pl-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] ring-1 ring-[var(--border-subtle)]">
                {initials}
              </div>
              <span className="hidden text-xs font-medium text-[var(--text-primary)] md:inline">{session.name}</span>
            </div>
          </div>
        </header>

        {/* Mobile expanded search bar */}
        {mobileSearchOpen && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 sm:hidden">
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                if (activeView !== "history" && e.target.value.trim()) onNavigate("history");
              }}
              placeholder={t("searchPlaceholder")}
              className="focus-mono h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 text-base text-[var(--text-primary)]"
            />
          </div>
        )}

        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">{children}</main>
      </div>
    </div>
  );
}
