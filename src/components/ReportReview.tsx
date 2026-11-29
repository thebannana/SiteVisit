"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ChevronLeft, FileDown, Filter, Loader2, Lock, LockOpen, PenLine, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { ChecklistItem, SignatureItem } from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";
import type { ItemChange, ReportDetail } from "@/lib/reportTypes";
import { cn } from "@/lib/utils";
import { ChecklistRenderer, type SignatureRecord } from "./ChecklistRenderer";
import { FILLABLE_TYPES, allItems, computeVisibility, lockedSegmentKeys, signatureItems } from "./checklistLogic";
import { EvidenceInspector, PhotoLightbox, RedFlagsBanner } from "./RightPanel";
import { PipelineProgress } from "./PipelineProgress";
import { SignModal, type SignTarget } from "./SignModal";
import { SummaryPlayer } from "./SummaryPlayer";
import { ReopenModal } from "./ReopenModal";
import { ReportHistory } from "./ReportHistory";
import { callApi } from "./api";
import { useI18n } from "./i18n";

type Items = Record<string, FilledItemResult>;

/** Same rule the server applies, so the screen updates before the save comes back. */
function optimistic(items: Items, itemId: string, change: ItemChange): Items {
  const cur = items[itemId] ?? { itemId, status: "missing", confidence: 0, evidence: [] };
  if (change.imageParts) {
    const imageParts = { ...cur.imageParts, ...change.imageParts };
    const any = Object.values(imageParts).some((l) => l.length > 0);
    return { ...items, [itemId]: { ...cur, imageParts, status: any ? "verified" : "missing", confidence: any ? 1 : 0, conflictNote: undefined } };
  }
  const v = change.value ?? undefined;
  const empty = v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
  return {
    ...items,
    [itemId]: { ...cur, value: empty ? undefined : v, status: empty ? "missing" : "verified", confidence: empty ? 0 : 1, conflictNote: empty ? cur.conflictNote : undefined },
  };
}

export function ReportReview({ initial, generatingNow, canReopen }: { initial: ReportDetail; generatingNow: boolean; canReopen: boolean }) {
  const router = useRouter();
  const { t, formatDate, formatDateTime } = useI18n();
  const [report, setReport] = useState(initial);
  const [items, setItems] = useState<Items>(initial.items);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveSeq = useRef(0);
  const [generating, setGenerating] = useState(generatingNow);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [signTarget, setSignTarget] = useState<SignTarget | null>(null);
  const [reopening, setReopening] = useState(false);
  const [homeownerPhone, setHomeownerPhone] = useState("");
  const [smsSent, setSmsSent] = useState<Record<string, { at: string; demo: boolean }>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);

  const closed = report.status === "closed";
  const checklist = report.checklist;
  const visibility = useMemo(() => computeVisibility(checklist, items), [checklist, items]);
  const itemById = useMemo(() => new Map(allItems(checklist).map((i) => [i.id, i])), [checklist]);
  const lockedSegments = useMemo(() => lockedSegmentKeys(checklist, Object.keys(report.signatures)), [checklist, report.signatures]);
  const signatures = useMemo(() => {
    const out: Record<string, SignatureRecord> = {};
    for (const [id, s] of Object.entries(report.signatures)) out[id] = { signedAt: s.signedAt, signerName: s.signerName, signerRole: s.signerRole, phoneHint: s.phoneHint, segmentKey: s.segmentKey };
    return out;
  }, [report.signatures]);

  const reload = async () => {
    const r = await callApi<{ report: ReportDetail; generating: boolean }>(`/api/reports/${report.id}`);
    if (r.kind === "ok") {
      setReport(r.data.report);
      setItems(r.data.report.items);
      setGenerating(r.data.generating);
    }
  };

  // ------------------------------------------------------------------ saving edits

  const save = async (itemId: string, change: ItemChange) => {
    if (closed) return;
    setItems((prev) => optimistic(prev, itemId, change));
    const seq = ++saveSeq.current;
    setSaveState("saving");
    setSaveError(null);
    const r = await callApi<{ items: Items }>(`/api/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changes: { [itemId]: change } }),
    });
    if (r.kind === "ok") {
      if (seq === saveSeq.current) {
        setItems(r.data.items);
        setSaveState("saved");
      }
    } else {
      setSaveState("error");
      setSaveError(r.kind === "error" ? r.message : t("review.err.save"));
      await reload();
    }
  };

  const editValue = (itemId: string, value: string | string[] | undefined) => save(itemId, { value: value ?? null });
  const addPhotos = (itemId: string, partId: string, urls: string[]) => {
    const existing = items[itemId]?.imageParts?.[partId] ?? [];
    save(itemId, { imageParts: { [partId]: [...existing, ...urls.filter((u) => !existing.includes(u))] } });
  };
  const removePhoto = (itemId: string, partId: string, url: string) =>
    save(itemId, { imageParts: { [partId]: (items[itemId]?.imageParts?.[partId] ?? []).filter((u) => u !== url) } });
  const uploadPhotos = async (itemId: string, partId: string, files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append("photos", f, f.name));
    setSaveState("saving");
    const r = await callApi<{ photos: { url: string }[] }>(`/api/reports/${report.id}/photos`, { method: "POST", body: form });
    if (r.kind !== "ok") {
      setSaveState("error");
      return setSaveError(r.kind === "error" ? r.message : t("review.err.upload"));
    }
    addPhotos(itemId, partId, r.data.photos.map((p) => p.url));
  };

  // ------------------------------------------------------------------ generation

  const runGeneration = async () => {
    setGenerating(true);
    await callApi(`/api/reports/${report.id}/generate`, { method: "POST" });
    await reload();
    setGenerating(false);
  };

  const deleteDraft = async () => {
    if (!window.confirm(t("review.confirmDelete", { title: report.title }))) return;
    const r = await callApi(`/api/reports/${report.id}`, { method: "DELETE" });
    if (r.kind === "ok") {
      router.push("/reports");
      router.refresh();
    } else setSaveError(r.kind === "error" ? r.message : t("review.err.delete"));
  };

  // ------------------------------------------------------------------ signing

  const segmentName = (segKey: string) => {
    const [bi, si] = segKey.split(":").map(Number);
    return checklist.blocks[bi]?.segments[si]?.name ?? "";
  };
  const visibleSignatures = signatureItems(checklist).filter((s) => visibility.items.has(s.item.id));
  const unsigned = visibleSignatures.filter((s) => !report.signatures[s.item.id]);
  const ownUnsigned = unsigned.filter((s) => s.item.signingPersonType === "User");
  const otherUnsigned = unsigned.filter((s) => s.item.signingPersonType !== "User");

  const requestSign = (item: SignatureItem, segKey: string) =>
    setSignTarget({
      itemIds: [item.id],
      title: item.locksSegment ? t("review.sign.lockSection") : t("review.sign.one"),
      subtitle: `${item.title} · ${segmentName(segKey)}`,
      needsPhone: item.signingPersonType !== "User",
    });

  const signAllOwn = () =>
    setSignTarget({
      itemIds: visibleSignatures.length === 0 ? [] : ownUnsigned.map((s) => s.item.id),
      title:
        visibleSignatures.length === 0
          ? t("review.sign.closeReport")
          : ownUnsigned.length === 1
            ? t("review.sign.count.one", { n: ownUnsigned.length })
            : t("review.sign.count.other", { n: ownUnsigned.length }),
      subtitle:
        visibleSignatures.length === 0
          ? t("review.sign.sub.close")
          : otherUnsigned.length
            ? t("review.sign.sub.customerSeparate")
            : t("review.sign.sub.all"),
      needsPhone: false,
    });

  // ------------------------------------------------------------------ derived

  const visibleFillable = allItems(checklist).filter((i) => FILLABLE_TYPES.has(i.type) && visibility.items.has(i.id));
  const counts = { filled: 0, verified: 0, conflict: 0, missing: 0 };
  for (const i of visibleFillable) counts[items[i.id]?.status ?? "missing"]++;
  const complete = counts.filled + counts.verified;
  const attentionItems = visibleFillable
    .filter((i) => !items[i.id] || items[i.id].status === "missing" || items[i.id].status === "conflict")
    .sort((a, b) => (items[a.id]?.status === "conflict" ? -1 : 1) - (items[b.id]?.status === "conflict" ? -1 : 1))
    .map((i) => ({ item: i, result: items[i.id] ?? { itemId: i.id, status: "missing" as const, confidence: 0, evidence: [] } }));
  const selectedItem: ChecklistItem | null = selectedItemId ? itemById.get(selectedItemId) ?? null : null;

  // ------------------------------------------------------------------ render

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line bg-surface px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link href="/reports" className="btn-ghost h-9 px-2 text-xs">
            <ChevronLeft className="h-4 w-4" strokeWidth={1.8} /> {t("review.back")}
          </Link>
          <div className="min-w-0 flex-1 basis-48">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-base font-semibold tracking-tight">{report.title}</h1>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                  closed ? "bg-ok-bg text-ok" : "bg-tag-bg text-tag",
                )}
              >
                {closed ? <Lock className="h-3 w-3" strokeWidth={2} /> : <PenLine className="h-3 w-3" strokeWidth={2} />}{" "}
                {closed ? t("review.closed", { date: formatDate(report.closedAt ?? 0) }) : t("review.draft")}
              </span>
            </div>
            <p className="truncate text-xs text-fg-2">{t("review.meta", { owner: report.ownerName, date: formatDateTime(report.createdAt) })}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!closed && (
              <span className="text-[11px] text-fg-3" aria-live="polite">
                {saveState === "saving" ? t("review.saving") : saveState === "saved" ? t("review.saved") : saveState === "error" ? t("review.notSaved") : ""}
              </span>
            )}
            {report.result && <SummaryPlayer reportId={report.id} version={report.updatedAt} />}
            {closed ? (
              <>
                {canReopen && (
                  <button type="button" onClick={() => setReopening(true)} className="btn-secondary h-9 px-3 text-xs">
                    <LockOpen className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("review.reopen")}
                  </button>
                )}
                <Link href={`/reports/${report.id}/print`} target="_blank" className="btn-primary h-9 px-3.5 text-xs">
                  <FileDown className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("review.savePdf")}
                </Link>
              </>
            ) : (
              <>
                <button type="button" onClick={deleteDraft} className="btn-secondary h-9 px-3 text-xs">
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("review.deleteDraft")}
                </button>
                {report.result && (ownUnsigned.length > 0 || visibleSignatures.length === 0) && (
                  <button type="button" onClick={signAllOwn} className="btn-primary h-9 px-3.5 text-xs">
                    <PenLine className="h-3.5 w-3.5" strokeWidth={1.8} />{" "}
                    {visibleSignatures.length === 0 ? t("review.signClose") : otherUnsigned.length ? t("review.signMine") : t("review.signAllClose")}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {report.result && (
          <div className="mt-3 grid grid-cols-4 gap-2 sm:flex sm:gap-6">
            <Stat label={t("review.stat.complete")} value={`${complete}/${visibleFillable.length}`} />
            <Stat label={t("review.stat.conflicts")} value={counts.conflict} tone={counts.conflict ? "warn" : undefined} />
            <Stat label={t("review.stat.missing")} value={counts.missing} tone={counts.missing ? "bad" : undefined} />
            <Stat label={t("review.stat.signed")} value={`${visibleSignatures.length - unsigned.length}/${visibleSignatures.length}`} />
          </div>
        )}
      </div>

      <div aria-live="polite">
        {saveError && (
          <p className="flex items-center gap-1.5 bg-bad-bg px-5 py-2 text-xs text-bad">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} /> {saveError}
          </p>
        )}
      </div>
      {!closed && report.result && otherUnsigned.length > 0 && ownUnsigned.length === 0 && (
        <p className="bg-subtle px-5 py-2 text-xs text-fg-2">{t("review.waitingCustomer")}</p>
      )}

      {!report.result ? (
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-10 sm:px-6 sm:py-12">
          <div className="card p-6">
            {generating ? (
              <>
                <p className="mb-5 flex items-center gap-2 text-sm font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t("review.generatingTitle")}
                </p>
                <PipelineProgress running finished={false} />
                <button type="button" onClick={reload} className="btn-ghost mt-5 h-9 px-2 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("review.checkAgain")}
                </button>
              </>
            ) : (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <AlertCircle className="h-4 w-4 text-bad" strokeWidth={1.8} /> {t("review.notGenerated")}
                </p>
                {report.runError && <p className="mt-3 rounded-xl bg-bad-bg px-3 py-2 text-xs break-words text-bad">{t("review.lastFailed", { error: report.runError })}</p>}
                <p className="mt-3 text-sm text-fg-2">{t("review.uploadsSaved")}</p>
                <button type="button" onClick={runGeneration} className="btn-primary mt-5 h-11 w-full sm:h-10">
                  <Sparkles className="h-4 w-4" strokeWidth={1.8} /> {t("review.generate")}
                </button>
              </>
            )}
          </div>
        </main>
      ) : (
        <main className="flex-1 lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <section className="min-w-0 p-4 sm:p-5 lg:overflow-y-auto">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">{checklist.name ?? t("review.checklistFallback")}</h2>
                <p className="text-sm text-fg-2">
                  {closed ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-ok" strokeWidth={1.8} /> {t("review.closedReadOnly")}
                    </span>
                  ) : (
                    t("review.hint")
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttentionOnly((v) => !v)}
                aria-pressed={attentionOnly}
                className={cn("h-9 px-3 text-xs", attentionOnly ? "btn-primary" : "btn-secondary")}
              >
                <Filter className="h-3.5 w-3.5" strokeWidth={1.8} /> {attentionOnly ? t("review.attentionOn") : t("review.attentionOff")}
              </button>
            </div>
            <ChecklistRenderer
              checklist={checklist}
              items={items}
              visibility={visibility}
              selectedItemId={selectedItemId}
              onSelect={setSelectedItemId}
              onEditValue={editValue}
              onAddPhotos={addPhotos}
              onRemovePhoto={removePhoto}
              onUploadPhotos={uploadPhotos}
              lockedSegments={lockedSegments}
              signatures={signatures}
              onRequestSign={requestSign}
              attentionOnly={attentionOnly}
              readOnly={closed}
            />
            <ReportHistory events={report.events} />
          </section>

          <aside className="space-y-6 border-t border-line bg-canvas p-4 sm:p-5 lg:overflow-y-auto lg:border-t-0 lg:border-l">
            <RedFlagsBanner key={report.result.runId} flags={report.result.flags} onOpenPhoto={setLightbox} />
            <EvidenceInspector
              item={selectedItem}
              result={selectedItemId ? items[selectedItemId] : undefined}
              run={report.result}
              attentionItems={closed ? [] : attentionItems}
              onSelectItem={setSelectedItemId}
              onOpenPhoto={setLightbox}
              homeownerPhone={homeownerPhone}
              onHomeownerPhone={setHomeownerPhone}
              smsSent={smsSent}
              onSmsSent={(itemId, demo) => setSmsSent((prev) => ({ ...prev, [itemId]: { at: new Date().toISOString(), demo } }))}
            />
          </aside>
        </main>
      )}

      {signTarget && (
        <SignModal
          reportId={report.id}
          target={signTarget}
          onClose={() => setSignTarget(null)}
          onSigned={(r) => {
            setReport(r);
            setItems(r.items);
            setSignTarget(null);
            router.refresh();
          }}
        />
      )}
      {reopening && (
        <ReopenModal
          reportId={report.id}
          signatureCount={Object.keys(report.signatures).length}
          onClose={() => setReopening(false)}
          onReopened={(r) => {
            setReport(r);
            setItems(r.items);
            setReopening(false);
            router.refresh();
          }}
        />
      )}
      {lightbox && <PhotoLightbox url={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "warn" | "bad" }) {
  return (
    <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
      <span className={cn("text-base font-semibold tabular-nums", tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-fg")}>{value}</span>
      <span className="truncate text-[11px] text-fg-2 sm:text-xs">{label}</span>
    </span>
  );
}
