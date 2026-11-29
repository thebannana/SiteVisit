"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AudioLines, BarChart3, FolderOpen, Home, LogOut, Menu, PlusCircle, Sun, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MessageKey } from "@/i18n/dictionary";
import { LocaleToggle, useI18n } from "./i18n";
import { ThemeToggle } from "./theme";

export type ShellUser = { firstName: string; lastName: string; role: "admin" | "user" };

type NavLink = { href: string; label: MessageKey; Icon: typeof Home; exact?: boolean };

const MAIN_LINKS: NavLink[] = [
  { href: "/", label: "nav.home", Icon: Home, exact: true },
  { href: "/reports/new", label: "nav.newVisit", Icon: PlusCircle },
  { href: "/transcriptions", label: "nav.transcriptions", Icon: AudioLines },
  { href: "/reports", label: "nav.reports", Icon: FolderOpen, exact: true },
];
const ADMIN_LINKS: NavLink[] = [
  { href: "/admin/users", label: "nav.users", Icon: Users },
  { href: "/admin/analytics", label: "nav.analytics", Icon: BarChart3 },
];

/**
 * Sidebar + top bar around every signed-in page. Same links and the same sign-out call as the
 * previous AppHeader; only the layout changed (sidebar on lg+, icon rail on sm–lg, drawer on mobile).
 */
export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const logout = async () => {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/login");
    router.refresh();
  };

  // Close the mobile drawer when navigating.
  useEffect(() => setDrawerOpen(false), [pathname]);

  const isActive = (l: NavLink) => (l.exact ? pathname === l.href : pathname.startsWith(l.href));
  const current = [...MAIN_LINKS, ...(user.role === "admin" ? ADMIN_LINKS : [])].find(isActive);

  return (
    <div className="flex h-screen bg-canvas text-fg print:block print:h-auto print:bg-white">
      {/* Sidebar: icon rail on sm–lg, full on lg+ */}
      <aside className="hidden shrink-0 flex-col border-r border-line bg-surface sm:flex sm:w-[72px] lg:w-64 print:hidden">
        <SidebarContent user={user} isActive={isActive} logout={logout} leaving={leaving} rail />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-glass px-3 backdrop-blur-xl sm:px-5 print:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t("shell.openMenu")}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-fg-2 hover:bg-subtle hover:text-fg sm:hidden"
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
          </button>
          <p className="min-w-0 truncate text-sm font-semibold tracking-tight">{current ? t(current.label) : t("app.name")}</p>
          <div className="ml-auto flex items-center gap-1.5">
            <LocaleToggle />
            <ThemeToggle />
            <span
              className="ml-1 hidden h-9 w-9 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-fg sm:inline-flex"
              title={`${user.firstName} ${user.lastName}`}
            >
              {initials(user)}
            </span>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto print:block print:overflow-visible">{children}</div>
      </div>

      {drawerOpen && (
        <MobileDrawer onClose={() => setDrawerOpen(false)} label={t("shell.closeMenu")}>
          <SidebarContent user={user} isActive={isActive} logout={logout} leaving={leaving} />
        </MobileDrawer>
      )}
    </div>
  );
}

function initials(u: ShellUser) {
  return `${u.firstName.charAt(0)}${u.lastName.charAt(0)}`.toUpperCase();
}

function SidebarContent({
  user,
  isActive,
  logout,
  leaving,
  rail,
}: {
  user: ShellUser;
  isActive: (l: NavLink) => boolean;
  logout: () => void;
  leaving: boolean;
  /** Collapse labels to icons between sm and lg. */
  rail?: boolean;
}) {
  const { t } = useI18n();
  const hideOnRail = rail ? "sm:hidden lg:inline" : "";
  const item = (l: NavLink) => {
    const active = isActive(l);
    return (
      <Link
        key={l.href}
        href={l.href}
        aria-current={active ? "page" : undefined}
        title={t(l.label)}
        className={cn(
          "flex h-11 items-center gap-3 rounded-xl px-3 text-sm transition duration-150",
          rail && "sm:justify-center sm:px-0 lg:justify-start lg:px-3",
          active ? "bg-subtle font-medium text-fg" : "text-fg-2 hover:bg-subtle hover:text-fg",
        )}
      >
        <l.Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
        <span className={cn("truncate", hideOnRail)}>{t(l.label)}</span>
      </Link>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <Link href="/" className={cn("flex h-14 shrink-0 items-center gap-2.5 px-4", rail && "sm:justify-center sm:px-0 lg:justify-start lg:px-4")}>
        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-btn text-btn-fg">
          <Sun className="h-4 w-4" strokeWidth={1.8} />
        </span>
        <span className={cn("text-sm font-semibold tracking-tight", hideOnRail)}>{t("app.name")}</span>
      </Link>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {MAIN_LINKS.map(item)}
        {user.role === "admin" && (
          <>
            <p className={cn("eyebrow px-3 pt-5 pb-1", hideOnRail)}>{t("nav.adminSection")}</p>
            {rail && <div className="mx-auto my-3 hidden h-px w-8 bg-line sm:block lg:hidden" />}
            {ADMIN_LINKS.map(item)}
          </>
        )}
      </nav>

      <div className="border-t border-line p-3">
        <div className={cn("flex items-center gap-3 rounded-xl px-2 py-2", rail && "sm:justify-center sm:px-0 lg:justify-start lg:px-2")}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold" title={`${user.firstName} ${user.lastName}`}>
            {initials(user)}
          </span>
          <div className={cn("min-w-0 flex-1", hideOnRail)}>
            <p className="truncate text-sm font-medium">
              {user.firstName} {user.lastName}
            </p>
            {user.role === "admin" && (
              <span className="mt-0.5 inline-flex rounded-full bg-tag-bg px-2 py-0.5 text-[10px] font-semibold tracking-wide text-tag uppercase">{t("shell.admin")}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={logout}
          disabled={leaving}
          title={t("shell.signOut")}
          className={cn(
            "mt-1 flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-fg-2 transition hover:bg-subtle hover:text-fg disabled:opacity-50",
            rail && "sm:justify-center sm:px-0 lg:justify-start lg:px-3",
          )}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
          <span className={hideOnRail}>{t("shell.signOut")}</span>
        </button>
      </div>
    </div>
  );
}

/** Off-canvas drawer for < sm: Esc / backdrop close, focus kept inside, body scroll locked. */
function MobileDrawer({ onClose, label, children }: { onClose: () => void; label: string; children: React.ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const panel = panelRef.current;
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>("a[href],button:not([disabled])") ?? []);
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 sm:hidden" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panelRef} className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-surface shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label={label}
          className="absolute top-2.5 right-2.5 inline-flex h-9 w-9 items-center justify-center rounded-xl text-fg-2 hover:bg-subtle"
        >
          <X className="h-5 w-5" strokeWidth={1.6} />
        </button>
        {children}
      </div>
    </div>
  );
}
