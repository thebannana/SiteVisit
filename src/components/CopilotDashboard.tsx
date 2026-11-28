"use client";

import { useMemo, useRef, useState } from "react";
import { BarChart3, ClipboardCheck, Filter, Sun } from "lucide-react";
import type { Checklist, ChecklistItem, SignatureItem } from "@/types/checklist.types";
import type { CopilotRunResult, FilledItemResult } from "@/types/copilot";
import { cn } from "@/lib/utils";
import { ChecklistRenderer, type SignatureRecord } from "./ChecklistRenderer";
import { computeVisibility, type ItemsState } from "./checklistLogic";
import { LeftPanel, PIPELINE_STAGES, VoiceWidgetPlaceholder, type StageState, type UploadedJson, type UploadedPhoto } from "./LeftPanel";
import { EvidenceInspector, PhotoLightbox, RedFlagsBanner } from "./RightPanel";
import { SignatureLockModal } from "./SignatureLockModal";
import { AnalyticsTab } from "./AnalyticsTab";
import { callApi } from "./api";
import {
  DEMO_CHECKLIST,
  FILLABLE_TYPES,
  PRESET_VISITS,
  allItems,
  mockResultForChecklist,
  mockResultForVisit,
  type Transcript,
} from "./mockData";

const STAGE_MS = 900;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRunResult(x: unknown): x is CopilotRunResult {
  return !!x && typeof x === "object" && "items" in x && "checklistTemplate" in x && Array.isArray((x as CopilotRunResult).checklistTemplate?.blocks);
}

export function CopilotDashboard() {
  const [tab, setTab] = useState<"copilot" | "analytics">("copilot");

  // Inputs
  const [visitId, setVisitId] = useState<string | null>(PRESET_VISITS[0].id);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [transcript, setTranscript] = useState<UploadedJson<Transcript> | null>(null);
  const [customChecklist, setCustomChecklist] = useState<UploadedJson<Checklist> | null>(null);

  // Run
  const [run, setRun] = useState<CopilotRunResult | null>(null);
  const [items, setItems] = useState<ItemsState>({});
  const [running, setRunning] = useState(false);
  const [stages, setStages] = useState<StageState[]>(PIPELINE_STAGES.map(() => "pending"));
  const [runNote, setRunNote] = useState<string | null>(null);
  const runToken = useRef(0);

  // Review
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [lockedSegments, setLockedSegments] = useState<Set<string>>(new Set());
  const [signatures, setSignatures] = useState<Record<string, SignatureRecord>>({});
  const [signing, setSigning] = useState<{ item: SignatureItem; segKey: string } | null>(null);
  const [homeownerPhone, setHomeownerPhone] = useState("");
  const [smsSent, setSmsSent] = useState<Record<string, { at: string; demo: boolean }>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);

  const checklist: Checklist = run?.checklistTemplate ?? customChecklist?.data ?? DEMO_CHECKLIST;
  const visibility = useMemo(() => computeVisibility(checklist, items), [checklist, items]);
  const itemById = useMemo(() => new Map(allItems(checklist).map((i) => [i.id, i])), [checklist]);

  const resetReview = () => {
    setSelectedItemId(null);
    setLockedSegments(new Set());
    setSignatures({});
    setSmsSent({});
  };

  // ------------------------------------------------------------------------------------------
  // Generate

  const generate = async () => {
    const token = ++runToken.current;
    setRunning(true);
    setRunNote(null);
    setStages(PIPELINE_STAGES.map((_, i) => (i === 0 ? "active" : "pending")));

    const preset = PRESET_VISITS.find((v) => v.id === visitId);
    const form = new FormData();
    if (visitId) form.append("visitId", visitId);
    form.append("checklist", JSON.stringify(customChecklist?.data ?? DEMO_CHECKLIST));
    const t = transcript?.data ?? preset?.transcript;
    if (t) form.append("transcript", JSON.stringify(t));
    photos.forEach((p) => form.append("photos", p.file, p.name));

    const request = callApi<unknown>("/api/pipeline/run", { method: "POST", body: form });

    // Animate the first three stages; the last stays active until the backend answers.
    for (let i = 1; i < PIPELINE_STAGES.length; i++) {
      await sleep(STAGE_MS);
      if (token !== runToken.current) return;
      setStages(PIPELINE_STAGES.map((_, j) => (j < i ? "done" : j === i ? "active" : "pending")));
    }
    const outcome = await request;
    await sleep(STAGE_MS / 2);
    if (token !== runToken.current) return;

    let result: CopilotRunResult;
    if (outcome.kind === "ok" && isRunResult(outcome.data)) {
      result = outcome.data;
      setRunNote(`Live pipeline · ${(result.stats.durationMs / 1000).toFixed(1)} s · run ${result.runId}`);
    } else {
      result = customChecklist ? mockResultForChecklist(customChecklist.data) : mockResultForVisit(visitId ?? "visit-1");
      if (photos.length) {
        result = {
          ...result,
          unassignedPhotos: [...photos.map((p) => ({ fileUrl: p.url, fileName: p.name, caption: p.name })), ...result.unassignedPhotos],
        };
      }
      setRunNote(
        outcome.kind === "error"
          ? `Pipeline error: ${outcome.message}. Showing demo result.`
          : "Pipeline route not live yet: showing the demo result for this visit.",
      );
    }

    setStages(PIPELINE_STAGES.map(() => "done"));
    resetReview();
    setRun(result);
    setItems(result.items);
    setRunning(false);
  };

  // ------------------------------------------------------------------------------------------
  // Human edits

  const baseResult = (itemId: string): FilledItemResult => items[itemId] ?? { itemId, status: "missing", confidence: 0, evidence: [] };

  const editValue = (itemId: string, value: string | string[] | undefined) => {
    setItems((prev) => {
      const cur = prev[itemId] ?? baseResult(itemId);
      const empty = value === undefined || (Array.isArray(value) && value.length === 0);
      return {
        ...prev,
        [itemId]: { ...cur, value, status: empty ? "missing" : "verified", confidence: empty ? 0 : 1, conflictNote: empty ? cur.conflictNote : undefined },
      };
    });
  };

  const addPhotos = (itemId: string, partId: string, urls: string[]) => {
    setItems((prev) => {
      const cur = prev[itemId] ?? baseResult(itemId);
      const existing = cur.imageParts?.[partId] ?? [];
      const merged = [...existing, ...urls.filter((u) => !existing.includes(u))];
      return {
        ...prev,
        [itemId]: { ...cur, imageParts: { ...cur.imageParts, [partId]: merged }, status: "verified", confidence: 1, conflictNote: undefined },
      };
    });
  };

  const removePhoto = (itemId: string, partId: string, url: string) => {
    setItems((prev) => {
      const cur = prev[itemId];
      if (!cur) return prev;
      const imageParts = { ...cur.imageParts, [partId]: (cur.imageParts?.[partId] ?? []).filter((u) => u !== url) };
      const any = Object.values(imageParts).some((l) => l.length > 0);
      return { ...prev, [itemId]: { ...cur, imageParts, status: any ? "verified" : "missing", confidence: any ? 1 : 0 } };
    });
  };

  // ------------------------------------------------------------------------------------------
  // Derived

  const visibleFillable = allItems(checklist).filter((i) => FILLABLE_TYPES.has(i.type) && visibility.items.has(i.id));
  const counts = { filled: 0, verified: 0, conflict: 0, missing: 0 };
  for (const i of visibleFillable) {
    const s = items[i.id]?.status;
    if (s) counts[s]++;
  }
  const complete = counts.filled + counts.verified;
  const attentionItems = visibleFillable
    .filter((i) => items[i.id] && (items[i.id].status === "missing" || items[i.id].status === "conflict"))
    .sort((a, b) => (items[a.id].status === "conflict" ? -1 : 1) - (items[b.id].status === "conflict" ? -1 : 1))
    .map((i) => ({ item: i, result: items[i.id] }));

  const selectedItem: ChecklistItem | null = selectedItemId ? itemById.get(selectedItemId) ?? null : null;

  const signingSegmentName = (() => {
    if (!signing) return "";
    const [bi, si] = signing.segKey.split(":").map(Number);
    return checklist.blocks[bi]?.segments[si]?.name ?? "";
  })();

  // ------------------------------------------------------------------------------------------

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-sky-600 text-white">
            <Sun className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-bold">Reonic Site Visit Copilot</p>
            <p className="hidden text-[10px] text-slate-500 xl:block">Photos + conversation → planner-ready checklist</p>
          </div>
        </div>
        <nav className="flex gap-1 rounded-lg bg-slate-100 p-1">
          <TabButton active={tab === "copilot"} onClick={() => setTab("copilot")} icon={<ClipboardCheck className="h-3.5 w-3.5" />}>
            Site Visit Copilot
          </TabButton>
          <TabButton active={tab === "analytics"} onClick={() => setTab("analytics")} icon={<BarChart3 className="h-3.5 w-3.5" />}>
            Benchmark & Analytics
          </TabButton>
        </nav>
        {tab === "copilot" && run && (
          <div className="ml-auto flex flex-wrap items-center gap-3 text-xs">
            <Stat label="Complete" value={`${complete}/${visibleFillable.length}`} cls="text-slate-900" />
            <Stat label="Verified" value={counts.verified} cls="text-emerald-700" />
            <Stat label="Conflicts" value={counts.conflict} cls="text-amber-700" />
            <Stat label="Missing" value={counts.missing} cls="text-rose-700" />
            <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${visibleFillable.length ? (complete / visibleFillable.length) * 100 : 0}%` }} />
            </div>
          </div>
        )}
      </header>

      {tab === "analytics" ? (
        <main className="flex-1 overflow-y-auto">
          <AnalyticsTab />
        </main>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-[230px_minmax(0,1fr)_300px] xl:grid-cols-[280px_minmax(0,1fr)_360px] 2xl:grid-cols-[300px_minmax(0,1fr)_400px]">
          <aside className="overflow-y-auto border-r border-slate-200 bg-slate-50 p-4">
            <LeftPanel
              presets={PRESET_VISITS}
              selectedVisitId={visitId}
              onSelectVisit={(id) => {
                setVisitId(id);
                setTranscript(null);
              }}
              photos={photos}
              transcript={transcript}
              checklist={customChecklist}
              onAddPhotos={(p) => setPhotos((prev) => [...prev, ...p])}
              onRemovePhoto={(url) => setPhotos((prev) => prev.filter((p) => p.url !== url))}
              onTranscript={(t) => {
                setTranscript(t);
                if (t) setVisitId(null);
              }}
              onChecklist={(c) => {
                setCustomChecklist(c);
                setRun(null);
                setItems({});
                resetReview();
                setStages(PIPELINE_STAGES.map(() => "pending"));
              }}
              onGenerate={generate}
              running={running}
              stages={stages}
              runNote={runNote}
              voiceSlot={<VoiceWidgetPlaceholder />}
            />
          </aside>

          <section className="overflow-y-auto p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h1 className="text-base font-bold text-slate-900">{checklist.name ?? "Site visit checklist"}</h1>
                <p className="text-xs text-slate-500">
                  {checklist.type} · {checklist.blocks.length} blocks ·{" "}
                  {run ? "click an item to inspect evidence, edit to verify" : "press “Generate Filled Checklist” to auto-fill"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttentionOnly((v) => !v)}
                disabled={!run}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium disabled:opacity-40",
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
              lockedSegments={lockedSegments}
              signatures={signatures}
              onRequestSign={(item, segKey) => setSigning({ item, segKey })}
              attentionOnly={attentionOnly}
            />
          </section>

          <aside className="space-y-5 overflow-y-auto border-l border-slate-200 bg-slate-50 p-4">
            {run ? (
              <RedFlagsBanner key={run.runId} flags={run.flags} onOpenPhoto={setLightbox} />
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
                Planner red flags appear here after generation.
              </div>
            )}
            <EvidenceInspector
              item={selectedItem}
              result={selectedItemId ? items[selectedItemId] : undefined}
              run={run}
              attentionItems={attentionItems}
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

      {signing && (
        <SignatureLockModal
          item={signing.item}
          segmentName={signingSegmentName}
          onClose={() => setSigning(null)}
          onSigned={(phone) => {
            const { item, segKey } = signing;
            setSignatures((prev) => ({ ...prev, [item.id]: { signedAt: new Date().toISOString(), phone, segmentKey: segKey } }));
            if (item.locksSegment) setLockedSegments((prev) => new Set(prev).add(segKey));
            setSigning(null);
          }}
        />
      )}
      {lightbox && <PhotoLightbox url={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function TabButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
      )}
    >
      {icon}
      {children}
    </button>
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

