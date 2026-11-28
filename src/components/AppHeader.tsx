"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart3, FolderOpen, Home, LogOut, PlusCircle, Sun, Users } from "lucide-react";
import { cn } from "@/lib/utils";

export type HeaderUser = { firstName: string; lastName: string; role: "admin" | "user" };

export function AppHeader({ user }: { user: HeaderUser }) {
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const links = [
    { href: "/", label: "Home", Icon: Home, exact: true },
    { href: "/reports/new", label: "New site visit", Icon: PlusCircle },
    { href: "/reports", label: "My reports", Icon: FolderOpen, exact: true },
    ...(user.role === "admin"
      ? [
          { href: "/admin/users", label: "Users", Icon: Users },
          { href: "/admin/analytics", label: "Analytics", Icon: BarChart3 },
        ]
      : []),
  ];

  const logout = async () => {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/login");
    router.refresh();
  };

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-5 py-2.5 print:hidden">
      <Link href="/" className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-sky-600 text-white">
          <Sun className="h-4 w-4" />
        </div>
        <span className="text-sm font-bold text-slate-900">Site Visit Copilot</span>
      </Link>
      <nav className="flex flex-wrap gap-1">
        {links.map(({ href, label, Icon, exact }) => {
          const active = exact ? pathname === href : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-xs">
        <span className="text-slate-600">
          {user.firstName} {user.lastName}
          {user.role === "admin" && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">ADMIN</span>}
        </span>
        <button
          type="button"
          onClick={logout}
          disabled={leaving}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>
    </header>
  );
}
