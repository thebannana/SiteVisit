"use client";

import { useEffect, useState } from "react";
import { AnalyticsTab } from "./AnalyticsTab";
import { AppShell, type AppView } from "./AppShell";
import type { AuthSession } from "./AuthLoginView";
import { DashboardHomeView } from "./DashboardHomeView";
import {
  deleteEntryById,
  loadEntries,
  resetEntries,
  upsertEntry,
  type Entry,
} from "./entriesStore";
import { HistoryView } from "./HistoryView";
import { ImportWizardView } from "./ImportWizardView";
import { PreviewEditView } from "./PreviewEditView";
import { SettingsView } from "./SettingsView";

interface Props {
  session: AuthSession;
  onLogout: () => void;
}

export function CopilotDashboard({ session, onLogout }: Props) {
  const [view, setView] = useState<AppView>("dashboard");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [activeEntry, setActiveEntry] = useState<Entry | null>(null);
  const [previewReadOnly, setPreviewReadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    setEntries(loadEntries());
  }, []);

  const handleSaveEntry = (entry: Entry) => {
    const next = upsertEntry(entry);
    setEntries(next);
    setActiveEntry(entry);
  };

  const handleDeleteEntry = (id: string) => {
    const next = deleteEntryById(id);
    setEntries(next);
    if (activeEntry?.id === id) {
      setActiveEntry(null);
      setView("history");
    }
  };

  const openEntry = (entry: Entry, readOnly: boolean) => {
    setActiveEntry(entry);
    setPreviewReadOnly(readOnly);
    setView("preview");
  };

  return (
    <AppShell
      activeView={view}
      onNavigate={(next) => setView(next)}
      session={session}
      onLogout={onLogout}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    >
      {view === "dashboard" && (
        <DashboardHomeView
          entries={entries}
          onNewEntry={() => setView("import")}
          onOpenEntry={(e) => openEntry(e, false)}
          onViewHistory={() => setView("history")}
        />
      )}

      {view === "import" && (
        <ImportWizardView
          onSaveDraft={(draft) => {
            const next = upsertEntry(draft);
            setEntries(next);
          }}
          onReviewEntry={(entry) => openEntry(entry, false)}
          onGoToHistory={() => setView("history")}
        />
      )}

      {view === "preview" && activeEntry && (
        <PreviewEditView
          key={activeEntry.id}
          entry={activeEntry}
          initialReadOnly={previewReadOnly}
          onSave={(updated) => {
            handleSaveEntry(updated);
            if (updated.status === "completed") {
              setView("history");
            }
          }}
          onBack={() => setView("history")}
        />
      )}

      {view === "history" && (
        <HistoryView
          entries={entries}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onNewEntry={() => setView("import")}
          onOpenEntry={(e) => openEntry(e, true)}
          onDeleteEntry={handleDeleteEntry}
        />
      )}

      {view === "analytics" && <AnalyticsTab />}

      {view === "settings" && (
        <SettingsView
          session={session}
          onResetWorkspace={() => setEntries(resetEntries())}
        />
      )}
    </AppShell>
  );
}
