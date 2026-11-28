"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Locale = "en" | "de";

const STORAGE_KEY = "reonic_locale";

const DICTIONARY = {
  en: {
    brand: "Reonic Copilot",
    brandSub: "Site Visit Intelligence",
    // Nav
    navDashboard: "Dashboard",
    navImport: "Import",
    navHistory: "History",
    navAnalytics: "Analytics",
    navSettings: "Settings",
    logout: "Log out",
    // Auth
    welcomeBack: "Welcome back",
    createAccount: "Create your account",
    authSubtitle: "Sign in to review site visits, checklists, and 2FA sign-offs.",
    signIn: "Sign In",
    signUp: "Sign Up",
    emailLabel: "Email",
    emailPlaceholder: "consultant@reonic.de",
    passwordLabel: "Password",
    passwordPlaceholder: "Enter your password",
    phoneLabel: "Mobile number (2FA)",
    phonePlaceholder: "+49 151 2345678",
    continueBtn: "Continue",
    sendingCode: "Sending code…",
    verifyTitle: "Verify your identity",
    verifySubtitle: "We sent a 6-digit code to",
    verifyBtn: "Verify & continue",
    verifying: "Verifying…",
    resendIn: "Resend code in",
    resendCode: "Resend code",
    backToLogin: "Back",
    invalidEmail: "Enter a valid email address.",
    invalidPassword: "Password must be at least 6 characters.",
    invalidPhone: "Enter a valid mobile number in international format, e.g. +49 151 2345678.",
    invalidOtp: "Code not accepted. Please check and try again.",
    otpNetworkError: "Verification service unavailable. Please retry.",
    demoOtpHint: "Demo mode: enter 123456 (or any 6 digits if offline).",
    legalNote: "Protected by Vonage Verify v2 & Aikido security checks.",
    heroIllusTitle: "Field-ready in seconds",
    heroIllusSub: "Photos, voice notes, and transcripts mapped into planner-ready Reonic checklists.",
    // Top bar
    searchPlaceholder: "Search entries…",
    shortcutHint: "/",
    notifications: "Notifications",
    noNotifications: "All caught up — no unread alerts.",
    // Dashboard Home
    heroTitle: "Capture your next site visit",
    heroDesc: "Import site photos, transcripts, or audio notes to generate a verified technical checklist.",
    newEntry: "New Entry",
    kpiTotal: "Total entries",
    kpiInProgress: "In progress",
    kpiCompleted: "Completed",
    kpiMetaLive: "Synced with analytics",
    kpiMetaLocal: "Local workspace",
    continueTitle: "Continue where you left off",
    continueEmpty: "No drafts in progress. Start a new entry to begin.",
    weeklyChartTitle: "Entries this week",
    recentActivityTitle: "Recent activity",
    viewAll: "View all",
    // Import Wizard
    importTitle: "New Entry",
    importBreadcrumb: "Dashboard / Import",
    stepLabel: "Step",
    stepOf: "of",
    stepType: "Type",
    stepUpload: "Upload",
    stepDetails: "Details",
    stepProcessing: "Processing",
    stepReview: "Review",
    stepDone: "Done",
    saveDraft: "Save draft",
    back: "Back",
    next: "Next",
    addMoreFiles: "Add more files",
    chooseTypeTitle: "Choose source material type",
    chooseTypeSub: "Select what you are importing or start from a demo site visit.",
    typeImage: "Site Photos",
    typeImageDesc: "Roof, meter cabinet, inverter & surroundings",
    typeAudio: "Audio Recording",
    typeAudioDesc: "Field walkthrough or voice memo",
    typeTranscript: "Transcript / JSON",
    typeTranscriptDesc: "Speaker-labeled transcript or checklist JSON",
    typeNotes: "Written Notes",
    typeNotesDesc: "Quick site observations & measurements",
    demoPresetsLabel: "Or load a preset demo visit",
    uploadTitle: "Upload files",
    uploadSub: "Drop photos, transcript.json, or checklist.json. macOS __MACOSX/ and ._ files are ignored automatically.",
    dropHere: "Click to upload or drag and drop",
    dropFormats: "JPG, PNG, HEIC, WEBP, JSON · Max 15 MB per file",
    uploadedFiles: "Uploaded files",
    noFilesYet: "No files uploaded yet. You can still continue with the selected preset.",
    uploadingPct: "Uploading…",
    uploadComplete: "Complete",
    cancel: "Cancel",
    importFilesBtn: "Import",
    detailsTitle: "Entry details",
    detailsSub: "Configure metadata and AI processing preferences.",
    titleField: "Entry title",
    titlePlaceholder: "e.g. Müller Residence — PV + Heat Pump",
    tagsField: "Tags",
    tagsPlaceholder: "Add tag and press Enter",
    languageField: "Primary language",
    autoDetectLabel: "Auto-detect language",
    identifySpeakersLabel: "Identify speakers (Consultant vs Homeowner)",
    processingTitle: "Processing site visit",
    processingSub: "Running multi-stage Gemini Vision, transcript extraction, and regulatory grounding.",
    retry: "Retry",
    statusQueued: "Queued",
    statusProcessing: "Processing",
    statusDone: "Done",
    statusFailed: "Failed",
    doneTitle: "Entry saved & ready",
    doneSub: "Your site visit has been processed and stored in your workspace.",
    viewEntry: "View entry",
    goToHistory: "Go to History",
    addAnother: "Add another",
    // Preview / Edit
    reviewEntry: "Review Entry",
    entryInfo: "Entry Info",
    sourceFiles: "Source Files",
    processedContent: "Processed Checklist",
    notesCard: "Consultant Notes",
    notesPlaceholder: "Add site observations, access instructions, or follow-up reminders…",
    summaryTitle: "Summary",
    filledCount: "Filled",
    missingCount: "Missing",
    conflictCount: "Conflicts",
    saveAsDraft: "Save as Draft",
    previewBtn: "Preview",
    confirmFinish: "Confirm / Finish",
    editBtn: "Edit",
    attentionOnly: "Needs attention only",
    showingAttention: "Showing needs attention",
    unsavedTitle: "Unsaved changes",
    unsavedBody: "You have unsaved edits on this entry. Leave without saving?",
    discardChanges: "Discard changes",
    keepEditing: "Keep editing",
    // History
    historyTitle: "History",
    historySub: "Review, edit, or export your processed site visits.",
    filterAll: "All",
    filterDraft: "Draft",
    filterProcessing: "Processing",
    filterCompleted: "Completed",
    filterFailed: "Failed",
    filtersBtn: "Filters",
    dateFilterAll: "Any time",
    dateFilter7d: "Last 7 days",
    dateFilter30d: "Last 30 days",
    openBtn: "Open",
    deleteBtn: "Delete",
    confirmDeleteTitle: "Delete entry?",
    confirmDeleteBody: "This removes the entry from your local workspace history.",
    emptyHistoryTitle: "No entries yet",
    emptyHistorySub: "Import site photos or a transcript to create your first checklist entry.",
    addFirstEntry: "Add your first entry",
    prevPage: "Previous",
    nextPage: "Next",
    pageLabel: "Page",
    // Settings
    settingsTitle: "Settings",
    settingsSub: "Appearance, language, and workspace preferences.",
    appearanceSection: "Appearance",
    themeLabel: "Theme",
    themeLight: "Light",
    themeDark: "Dark",
    themeSystem: "System",
    languageSection: "Language",
    languageLabel: "Interface language",
    profileSection: "Profile & 2FA",
    nameLabel: "Name",
    defaultPhoneLabel: "Default 2FA phone",
    workspaceSection: "Workspace",
    clearDraftsLabel: "Reset demo entries",
    clearDraftsBtn: "Reset",
    resetDone: "Workspace entries reset to defaults.",
  },
  de: {
    brand: "Reonic Copilot",
    brandSub: "Baustellen-Intelligenz",
    // Nav
    navDashboard: "Übersicht",
    navImport: "Importieren",
    navHistory: "Verlauf",
    navAnalytics: "Analysen",
    navSettings: "Einstellungen",
    logout: "Abmelden",
    // Auth
    welcomeBack: "Willkommen zurück",
    createAccount: "Konto erstellen",
    authSubtitle: "Melde dich an, um Vor-Ort-Termine, Checklisten und 2FA-Freigaben zu prüfen.",
    signIn: "Anmelden",
    signUp: "Registrieren",
    emailLabel: "E-Mail",
    emailPlaceholder: "berater@reonic.de",
    passwordLabel: "Passwort",
    passwordPlaceholder: "Passwort eingeben",
    phoneLabel: "Mobilnummer (2FA)",
    phonePlaceholder: "+49 151 2345678",
    continueBtn: "Weiter",
    sendingCode: "Code wird gesendet…",
    verifyTitle: "Identität bestätigen",
    verifySubtitle: "Wir haben einen 6-stelligen Code gesendet an",
    verifyBtn: "Bestätigen & weiter",
    verifying: "Wird geprüft…",
    resendIn: "Code erneut senden in",
    resendCode: "Code erneut senden",
    backToLogin: "Zurück",
    invalidEmail: "Bitte eine gültige E-Mail-Adresse eingeben.",
    invalidPassword: "Das Passwort muss mindestens 6 Zeichen lang sein.",
    invalidPhone: "Bitte eine gültige Mobilnummer im internationalen Format eingeben, z. B. +49 151 2345678.",
    invalidOtp: "Code nicht akzeptiert. Bitte erneut versuchen.",
    otpNetworkError: "Verifizierungsdienst nicht erreichbar. Bitte erneut versuchen.",
    demoOtpHint: "Demo-Modus: 123456 eingeben (oder offline beliebige 6 Ziffern).",
    legalNote: "Geschützt durch Vonage Verify v2 & Aikido-Sicherheitsprüfungen.",
    heroIllusTitle: "In Sekunden planungsfertig",
    heroIllusSub: "Fotos, Sprachnotizen und Transkripte direkt in die Reonic-Checkliste übertragen.",
    // Top bar
    searchPlaceholder: "Einträge suchen…",
    shortcutHint: "/",
    notifications: "Benachrichtigungen",
    noNotifications: "Alles erledigt — keine ungelesenen Hinweise.",
    // Dashboard Home
    heroTitle: "Nächsten Vor-Ort-Termin erfassen",
    heroDesc: "Importiere Fotos, Transkripte oder Sprachnotizen für eine geprüfte technische Checkliste.",
    newEntry: "Neuer Eintrag",
    kpiTotal: "Einträge gesamt",
    kpiInProgress: "In Bearbeitung",
    kpiCompleted: "Abgeschlossen",
    kpiMetaLive: "Mit Analysen synchronisiert",
    kpiMetaLocal: "Lokaler Arbeitsbereich",
    continueTitle: "Dort weitermachen, wo du aufgehört hast",
    continueEmpty: "Keine offenen Entwürfe. Starte einen neuen Eintrag.",
    weeklyChartTitle: "Einträge diese Woche",
    recentActivityTitle: "Letzte Aktivitäten",
    viewAll: "Alle anzeigen",
    // Import Wizard
    importTitle: "Neuer Eintrag",
    importBreadcrumb: "Übersicht / Importieren",
    stepLabel: "Schritt",
    stepOf: "von",
    stepType: "Typ",
    stepUpload: "Upload",
    stepDetails: "Details",
    stepProcessing: "Verarbeitung",
    stepReview: "Prüfung",
    stepDone: "Fertig",
    saveDraft: "Entwurf speichern",
    back: "Zurück",
    next: "Weiter",
    addMoreFiles: "Weitere Dateien",
    chooseTypeTitle: "Quellmaterial auswählen",
    chooseTypeSub: "Wähle das Eingabeformat oder starte mit einem Demo-Termin.",
    typeImage: "Baustellen-Fotos",
    typeImageDesc: "Dach, Zählerschrank, Wechselrichter & Umgebung",
    typeAudio: "Audio-Aufnahme",
    typeAudioDesc: "Begehung oder Sprachmemo",
    typeTranscript: "Transkript / JSON",
    typeTranscriptDesc: "Transkript mit Sprechern oder Checklisten-JSON",
    typeNotes: "Schriftliche Notizen",
    typeNotesDesc: "Kurze Beobachtungen & Messwerte",
    demoPresetsLabel: "Oder Demo-Termin laden",
    uploadTitle: "Dateien hochladen",
    uploadSub: "Fotos, transcript.json oder checklist.json ablegen. macOS __MACOSX/ und ._ Dateien werden ignoriert.",
    dropHere: "Klicken oder Dateien hierher ziehen",
    dropFormats: "JPG, PNG, HEIC, WEBP, JSON · Max. 15 MB pro Datei",
    uploadedFiles: "Hochgeladene Dateien",
    noFilesYet: "Noch keine Dateien hochgeladen. Du kannst trotzdem mit dem Demo-Termin fortfahren.",
    uploadingPct: "Wird hochgeladen…",
    uploadComplete: "Fertig",
    cancel: "Abbrechen",
    importFilesBtn: "Importieren",
    detailsTitle: "Eintragsdetails",
    detailsSub: "Metadaten und KI-Verarbeitungsoptionen festlegen.",
    titleField: "Titel des Eintrags",
    titlePlaceholder: "z. B. Haus Müller — PV + Wärmepumpe",
    tagsField: "Tags",
    tagsPlaceholder: "Tag eingeben und Enter drücken",
    languageField: "Hauptsprache",
    autoDetectLabel: "Sprache automatisch erkennen",
    identifySpeakersLabel: "Sprecher erkennen (Berater vs. Eigentümer)",
    processingTitle: "Termin wird verarbeitet",
    processingSub: "Mehrstufige Gemini-Vision-Analyse, Transkript-Extraktion und Regelwerksprüfung.",
    retry: "Wiederholen",
    statusQueued: "Wartend",
    statusProcessing: "Läuft",
    statusDone: "Fertig",
    statusFailed: "Fehlgeschlagen",
    doneTitle: "Eintrag gespeichert",
    doneSub: "Der Vor-Ort-Termin wurde verarbeitet und im Arbeitsbereich gespeichert.",
    viewEntry: "Eintrag öffnen",
    goToHistory: "Zum Verlauf",
    addAnother: "Weiteren erfassen",
    // Preview / Edit
    reviewEntry: "Eintrag prüfen",
    entryInfo: "Eintrags-Info",
    sourceFiles: "Quelldateien",
    processedContent: "Ausgefüllte Checkliste",
    notesCard: "Berater-Notizen",
    notesPlaceholder: "Beobachtungen, Zugangshinweise oder offene Punkte notieren…",
    summaryTitle: "Zusammenfassung",
    filledCount: "Ausgefüllt",
    missingCount: "Fehlend",
    conflictCount: "Konflikte",
    saveAsDraft: "Als Entwurf",
    previewBtn: "Vorschau",
    confirmFinish: "Bestätigen & abschließen",
    editBtn: "Bearbeiten",
    attentionOnly: "Nur offene Punkte",
    showingAttention: "Zeige offene Punkte",
    unsavedTitle: "Ungespeicherte Änderungen",
    unsavedBody: "Es gibt ungespeicherte Änderungen. Wirklich verwerfen?",
    discardChanges: "Verwerfen",
    keepEditing: "Weiter bearbeiten",
    // History
    historyTitle: "Verlauf",
    historySub: "Verarbeitete Vor-Ort-Termine prüfen, bearbeiten oder exportieren.",
    filterAll: "Alle",
    filterDraft: "Entwurf",
    filterProcessing: "Läuft",
    filterCompleted: "Fertig",
    filterFailed: "Fehler",
    filtersBtn: "Filter",
    dateFilterAll: "Jederzeit",
    dateFilter7d: "Letzte 7 Tage",
    dateFilter30d: "Letzte 30 Tage",
    openBtn: "Öffnen",
    deleteBtn: "Löschen",
    confirmDeleteTitle: "Eintrag löschen?",
    confirmDeleteBody: "Der Eintrag wird aus dem lokalen Verlauf entfernt.",
    emptyHistoryTitle: "Noch keine Einträge",
    emptyHistorySub: "Importiere Baustellen-Fotos oder ein Transkript, um den ersten Eintrag zu erstellen.",
    addFirstEntry: "Ersten Eintrag erstellen",
    prevPage: "Zurück",
    nextPage: "Weiter",
    pageLabel: "Seite",
    // Settings
    settingsTitle: "Einstellungen",
    settingsSub: "Darstellung, Sprache und Arbeitsbereich verwalten.",
    appearanceSection: "Darstellung",
    themeLabel: "Design",
    themeLight: "Hell",
    themeDark: "Dunkel",
    themeSystem: "System",
    languageSection: "Sprache",
    languageLabel: "Oberflächensprache",
    profileSection: "Profil & 2FA",
    nameLabel: "Name",
    defaultPhoneLabel: "Standard-2FA-Nummer",
    workspaceSection: "Arbeitsbereich",
    clearDraftsLabel: "Demo-Einträge zurücksetzen",
    clearDraftsBtn: "Zurücksetzen",
    resetDone: "Einträge wurden auf Standardwerte zurückgesetzt.",
  },
} as const;

export type TranslationKeys = keyof typeof DICTIONARY.en;

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKeys) => string;
  formatDate: (iso: string) => string;
  formatRelative: (iso: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Locale | null;
      if (saved === "en" || saved === "de") {
        setLocaleState(saved);
      } else if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("de")) {
        setLocaleState("de");
      }
    } catch {
      // ignore
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: TranslationKeys): string => DICTIONARY[locale][key] ?? DICTIONARY.en[key],
    [locale],
  );

  const formatDate = useCallback(
    (iso: string): string => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
    },
    [locale],
  );

  const formatRelative = useCallback(
    (iso: string): string => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      const diffSec = Math.round((d.getTime() - Date.now()) / 1000);
      const rtf = new Intl.RelativeTimeFormat(locale === "de" ? "de-DE" : "en-US", { numeric: "auto" });
      if (Math.abs(diffSec) < 60) return rtf.format(diffSec, "second");
      const diffMin = Math.round(diffSec / 60);
      if (Math.abs(diffMin) < 60) return rtf.format(diffMin, "minute");
      const diffHr = Math.round(diffMin / 60);
      if (Math.abs(diffHr) < 24) return rtf.format(diffHr, "hour");
      return rtf.format(Math.round(diffHr / 24), "day");
    },
    [locale],
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, t, formatDate, formatRelative }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return ctx;
}
