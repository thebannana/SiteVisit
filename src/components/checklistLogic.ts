import type { Checklist, ChecklistItem, ConditionalAction, SignatureItem } from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";

export type ItemsState = Record<string, FilledItemResult>;

/** Stable key for a segment (segments have no id in the schema). */
export const segmentKey = (blockIndex: number, segmentIndex: number) => `${blockIndex}:${segmentIndex}`;

/** Whether a Checkbox / Radio / Image part counts as filled, per the `partFilled` condition semantics. */
export function isPartFilled(item: ChecklistItem | undefined, result: FilledItemResult | undefined, partId: string): boolean {
  if (!item || !result) return false;
  switch (item.type) {
    case "Radio":
      return result.value === partId;
    case "Checkbox":
      return Array.isArray(result.value) && result.value.includes(partId);
    case "Image":
      return (result.imageParts?.[partId]?.length ?? 0) > 0;
    default:
      return false;
  }
}

export type Visibility = {
  blocks: Set<number>;
  segments: Set<string>;
  items: Set<string>;
};

/**
 * Walks the checklist in display order and evaluates every `conditionalAction`.
 * Parts of a hidden item count as not filled, so dependents of hidden items are evaluated correctly.
 */
export function computeVisibility(checklist: Checklist, state: ItemsState): Visibility {
  const byId = new Map<string, ChecklistItem>();
  const visibleItems = new Set<string>();
  const visibleBlocks = new Set<number>();
  const visibleSegments = new Set<string>();

  const holds = (ca: ConditionalAction | undefined): boolean => {
    if (!ca) return true;
    const { itemId, partId, filled } = ca.condition;
    const filledNow = visibleItems.has(itemId) && isPartFilled(byId.get(itemId), state[itemId], partId);
    const conditionHolds = filledNow === filled;
    return ca.action === "show" ? conditionHolds : !conditionHolds;
  };

  checklist.blocks.forEach((block, bi) => {
    // Register ids up front so conditions can find the item definitions.
    block.segments.forEach((s) => s.items.forEach((i) => byId.set(i.id, i)));
    const blockVisible = holds(block.conditionalAction);
    if (blockVisible) visibleBlocks.add(bi);
    block.segments.forEach((segment, si) => {
      const segVisible = blockVisible && holds(segment.conditionalAction);
      if (segVisible) visibleSegments.add(segmentKey(bi, si));
      segment.items.forEach((item) => {
        if (segVisible && holds(item.conditionalAction)) visibleItems.add(item.id);
      });
    });
  });

  return { blocks: visibleBlocks, segments: visibleSegments, items: visibleItems };
}

/** Item types the copilot fills and the user can edit. */
export const FILLABLE_TYPES = new Set(["Checkbox", "Radio", "Image", "Freetext"]);

export function allItems(checklist: Checklist): ChecklistItem[] {
  return checklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items));
}

/** Every Signature item with the key of the segment it lives in. */
export function signatureItems(checklist: Checklist): { item: SignatureItem; segmentKey: string }[] {
  const out: { item: SignatureItem; segmentKey: string }[] = [];
  checklist.blocks.forEach((b, bi) =>
    b.segments.forEach((s, si) =>
      s.items.forEach((i) => {
        if (i.type === "Signature") out.push({ item: i, segmentKey: segmentKey(bi, si) });
      }),
    ),
  );
  return out;
}

/** Segment key for each item id. */
export function segmentOfItems(checklist: Checklist): Map<string, string> {
  const m = new Map<string, string>();
  checklist.blocks.forEach((b, bi) => b.segments.forEach((s, si) => s.items.forEach((i) => m.set(i.id, segmentKey(bi, si)))));
  return m;
}

/** Segments locked by a signed Signature item with `locksSegment`. */
export function lockedSegmentKeys(checklist: Checklist, signedItemIds: Iterable<string>): Set<string> {
  const signed = new Set(signedItemIds);
  return new Set(signatureItems(checklist).filter((s) => s.item.locksSegment && signed.has(s.item.id)).map((s) => s.segmentKey));
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Human-readable label of an item's current value (for the inspector / summaries). */
export function describeValue(item: ChecklistItem, result: FilledItemResult | undefined): string {
  if (!result || result.value === undefined) return "—";
  if (item.type === "Radio") return item.parts.find((p) => p.id === result.value)?.text ?? String(result.value);
  if (item.type === "Checkbox" && Array.isArray(result.value))
    return item.parts.filter((p) => (result.value as string[]).includes(p.id)).map((p) => p.text).join(", ") || "—";
  return Array.isArray(result.value) ? result.value.join(", ") : result.value;
}
