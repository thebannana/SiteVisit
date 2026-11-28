"use client";

import { useEffect, useState } from "react";
import { AuthLoginView, type AuthSession } from "@/components/AuthLoginView";
import { CopilotDashboard } from "@/components/CopilotDashboard";
import { I18nProvider } from "@/components/i18n";
import { ThemeProvider } from "@/components/theme";

const AUTH_STORAGE_KEY = "reonic_auth_session_v1";

function AuthGate() {
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        setSession(JSON.parse(raw) as AuthSession);
      }
    } catch {
      // ignore invalid session
    }
    setHydrated(true);
  }, []);

  const handleAuthenticated = (next: AuthSession) => {
    setSession(next);
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleLogout = () => {
    setSession(null);
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="h-6 w-32 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-[var(--bg-track)]" />
        </div>
      </div>
    );
  }

  if (!session) {
    return <AuthLoginView onAuthenticated={handleAuthenticated} />;
  }

  return <CopilotDashboard session={session} onLogout={handleLogout} />;
}

export default function Home() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthGate />
      </I18nProvider>
    </ThemeProvider>
  );
}
