"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ChevronLeft, FileDown, Filter, Loader2, Lock, PenLine, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { ChecklistItem, SignatureItem } from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";
import type { ItemChange, ReportDetail } from "@/lib/reportTypes";
import { cn } from "@/lib/utils";
import { ChecklistRenderer, type SignatureRecord } from "./ChecklistRenderer";
import { FILLABLE_TYPES, allItems, computeVisibility, lockedSegmentKeys, signatureItems } from "./checklistLogic";
import { EvidenceInspector, PhotoLightbox, RedFlagsBanner } from "./RightPanel";
import { PipelineProgress } from "./PipelineProgress";
import { SignModal, type SignTarget } from "./SignModal";
import { callApi } from "./api";
import { formatDate, formatDateTime } from "@/lib/format";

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

export function ReportReview({ initial, generatingNow }: { initial: ReportDetail; generatingNow: boolean }) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [items, setItems] = useState<Items>(initial.items);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveSeq = useRef(0);
  const [generating, setGenerating] = useState(generatingNow);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [signTarget, setSignTarget] = useState<SignTarget | null>(null);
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
    for (const [id, s] of Object.entries(report.signatures)) out[id] = { signedAt: s.signedAt, signerName: s.signerName, segmentKey: s.segmentKey };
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
      setSaveError(r.kind === "error" ? r.message : "Could not save. Check your connection.");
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
      return setSaveError(r.kind === "error" ? r.message : "Upload failed.");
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
    if (!window.confirm(`Delete the draft “${report.title}”? This can’t be undone.`)) return;
    const r = await callApi(`/api/reports/${report.id}`, { method: "DELETE" });
    if (r.kind === "ok") {
      router.push("/reports");
      router.refresh();
    } else setSaveError(r.kind === "error" ? r.message : "Could not delete.");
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
      title: item.locksSegment ? "Sign & lock section" : "Sign",
      subtitle: `${item.title} · ${segmentName(segKey)}`,
      needsPhone: item.signingPersonType !== "User",
    });

  const signAllOwn = () =>
    setSignTarget({
      itemIds: visibleSignatures.length === 0 ? [] : ownUnsigned.map((s) => s.item.id),
      title: visibleSignatures.length === 0 ? "Sign & close report" : `Sign ${ownUnsigned.length} signature${ownUnsigned.length === 1 ? "" : "s"}`,
      subtitle:
        visibleSignatures.length === 0
          ? "Confirms the report and closes it."
          : otherUnsigned.length
            ? "Your signatures. The customer signs their own field separately."
            : "Signs every remaining field and closes the report.",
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
      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-200 bg-white px-5 py-2.5">
        <Link href="/reports" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
          <ChevronLeft className="h-4 w-4" /> Reports
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold text-slate-900">{report.title}</h1>
          <p className="text-[11px] text-slate-500">
            {report.ownerName} · created {formatDateTime(report.createdAt)}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
            closed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800",
          )}
        >
          {closed ? <Lock className="h-3 w-3" /> : <PenLine className="h-3 w-3" />} {closed ? `Closed ${formatDate(report.closedAt ?? 0)}` : "Draft"}
        </span>
        {report.result && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Stat label="complete" value={`${complete}/${visibleFillable.length}`} cls="text-slate-900" />
            <Stat label="conflicts" value={counts.conflict} cls="text-amber-700" />
            <Stat label="missing" value={counts.missing} cls="text-rose-700" />
            <Stat label="signed" value={`${visibleSignatures.length - unsigned.length}/${visibleSignatures.length}`} cls="text-violet-700" />
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {!closed && (
            <span className="text-[11px] text-slate-400">
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "All changes saved" : saveState === "error" ? "Not saved" : ""}
            </span>
          )}
          {closed ? (
            <Link
              href={`/reports/${report.id}/print`}
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FileDown className="h-3.5 w-3.5" /> Save as PDF
            </Link>
          ) : (
            <>
              <button type="button" onClick={deleteDraft} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50">
                <Trash2 className="h-3.5 w-3.5" /> Delete draft
              </button>
              {report.result && (ownUnsigned.length > 0 || visibleSignatures.length === 0) && (
                <button
                  type="button"
                  onClick={signAllOwn}
                  className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700"
                >
                  <PenLine className="h-3.5 w-3.5" /> {visibleSignatures.length === 0 ? "Sign & close" : otherUnsigned.length ? "Sign my fields" : "Sign all & close"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {saveError && (
        <p className="flex items-center gap-1.5 bg-rose-50 px-5 py-1.5 text-xs text-rose-700">
          <AlertCircle className="h-3.5 w-3.5" /> {saveError}
        </p>
      )}
      {!closed && report.result && otherUnsigned.length > 0 && ownUnsigned.length === 0 && (
        <p className="bg-violet-50 px-5 py-1.5 text-xs text-violet-800">Waiting for the customer’s signature: use “Sign” on their field to send the code to their phone.</p>
      )}

      {!report.result ? (
        <main className="mx-auto w-full max-w-lg flex-1 px-6 py-12">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            {generating ? (
              <>
                <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Loader2 className="h-4 w-4 animate-spin" /> The copilot is filling in the checklist…
                </p>
                <PipelineProgress running finished={false} />
                <button type="button" onClick={reload} className="mt-4 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
                  <RefreshCw className="h-3.5 w-3.5" /> Check again
                </button>
              </>
            ) : (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <AlertCircle className="h-4 w-4 text-rose-600" /> The checklist hasn’t been generated yet
                </p>
                {report.runError && <p className="mt-2 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">Last attempt failed: {report.runError}</p>}
                <p className="mt-2 text-xs text-slate-500">Your uploads are saved in this draft. Try again:</p>
                <button
                  type="button"
                  onClick={runGeneration}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-600 to-emerald-600 py-2.5 text-sm font-semibold text-white"
                >
                  <Sparkles className="h-4 w-4" /> Generate checklist
                </button>
              </>
            )}
          </div>
        </main>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <section className="overflow-y-auto p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">{checklist.name ?? "Site visit checklist"}</h2>
                <p className="text-xs text-slate-500">
                  {closed ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Signed and closed. This report is read-only.
                    </span>
                  ) : (
                    "Click an item to see its evidence. Fix anything wrong or missing, then sign."
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttentionOnly((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium",
                  attentionOnly ? "border-amber-400 bg-amber-50 text-amber-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                <Filter className="h-3.5 w-3.5" /> {attentionOnly ? "Showing needs attention" : "Needs attention only"}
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
          </section>

          <aside className="space-y-5 overflow-y-auto border-l border-slate-200 bg-slate-50 p-4">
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
      {lightbox && <PhotoLightbox url={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function Stat({ label, value, cls }: { label: string; value: number | string; cls: string }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className={cn("text-sm font-bold tabular-nums", cls)}>{value}</span>
      <span className="text-slate-500">{label}</span>
    </span>
  );
}
