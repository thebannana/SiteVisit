import type {
  CheckboxItem,
  Checklist,
  ChecklistItem,
  ConditionalAction,
  ImageItem,
  RadioItem,
} from "@/types/checklist.types";
import type { FilledItemResult } from "@/types/copilot";

export interface ShortPartDescriptor {
  shortId: string;
  realId: string;
  label: string;
  required?: boolean;
}

export interface ShortItemDescriptor {
  shortId: string;
  realId: string;
  blockName: string;
  segmentName: string;
  type: "Radio" | "Checkbox" | "Freetext" | "Image";
  title: string;
  description: string;
  required?: boolean;
  parts: ShortPartDescriptor[];
  conditionalAction?: ConditionalAction;
}

export interface ChecklistShortIndex {
  items: ShortItemDescriptor[];
  shortToRealItem: Record<string, string>;
  realToShortItem: Record<string, string>;
  shortToRealPart: Record<string, { itemId: string; partId: string }>;
  realPartToShort: Record<string, string>;
}

const ACTIONABLE_TYPES = new Set(["Radio", "Checkbox", "Freetext", "Image"]);

function extractParts(item: ChecklistItem, shortItemId: string): ShortPartDescriptor[] {
  if (item.type === "Radio") {
    return (item as RadioItem).parts.map((p, idx) => ({
      shortId: `${shortItemId}_P${idx + 1}`,
      realId: p.id,
      label: p.text,
    }));
  }
  if (item.type === "Checkbox") {
    return (item as CheckboxItem).parts.map((p, idx) => ({
      shortId: `${shortItemId}_P${idx + 1}`,
      realId: p.id,
      label: p.text,
      required: p.required,
    }));
  }
  if (item.type === "Image") {
    return (item as ImageItem).parts.map((p, idx) => ({
      shortId: `${shortItemId}_P${idx + 1}`,
      realId: p.id,
      label: p.description ? `${p.title} (${p.description})` : p.title,
      required: p.required,
    }));
  }
  return [];
}

/**
 * Walks any Reonic Checklist and assigns collision-free short IDs (ITEM_1, ITEM_1_P1...)
 * so Gemini never has to emit 36-character UUIDs.
 */
export function buildChecklistShortIndex(checklist: Checklist): ChecklistShortIndex {
  const items: ShortItemDescriptor[] = [];
  const shortToRealItem: Record<string, string> = {};
  const realToShortItem: Record<string, string> = {};
  const shortToRealPart: Record<string, { itemId: string; partId: string }> = {};
  const realPartToShort: Record<string, string> = {};

  let counter = 1;

  for (const block of checklist.blocks) {
    for (const segment of block.segments) {
      for (const item of segment.items) {
        if (!ACTIONABLE_TYPES.has(item.type)) continue;

        const shortId = `ITEM_${counter++}`;
        const parts = extractParts(item, shortId);

        shortToRealItem[shortId] = item.id;
        realToShortItem[item.id] = shortId;
        for (const part of parts) {
          shortToRealPart[part.shortId] = { itemId: item.id, partId: part.realId };
          realPartToShort[`${item.id}:${part.realId}`] = part.shortId;
        }

        const title = "title" in item ? item.title : "";
        const description = "description" in item ? item.description : "";
        const required = "required" in item ? item.required : undefined;

        items.push({
          shortId,
          realId: item.id,
          blockName: block.name,
          segmentName: segment.name,
          type: item.type as ShortItemDescriptor["type"],
          title,
          description,
          required,
          parts,
          conditionalAction: item.conditionalAction,
        });
      }
    }
  }

  return {
    items,
    shortToRealItem,
    realToShortItem,
    shortToRealPart,
    realPartToShort,
  };
}

/**
 * Checks whether a single part is filled in the current results map.
 */
function isPartFilled(
  itemId: string,
  partId: string,
  visibleItems: Set<string>,
  results: Record<string, FilledItemResult>
): boolean {
  // Per checklist.types.ts: "The parts of a hidden item count as not filled."
  if (!visibleItems.has(itemId)) return false;

  const res = results[itemId];
  if (!res) return false;

  if (typeof res.value === "string") {
    return res.value === partId;
  }
  if (Array.isArray(res.value)) {
    return res.value.includes(partId);
  }
  if (res.imageParts && Array.isArray(res.imageParts[partId])) {
    return res.imageParts[partId].length > 0;
  }
  return false;
}

function evaluateCondition(
  action: ConditionalAction | undefined,
  visibleItems: Set<string>,
  results: Record<string, FilledItemResult>
): boolean {
  if (!action) return true;
  const { condition } = action;
  const currentlyFilled = isPartFilled(
    condition.itemId,
    condition.partId,
    visibleItems,
    results
  );
  const holds = currentlyFilled === condition.filled;
  return action.action === "show" ? holds : !holds;
}

/**
 * Evaluates all block/segment/item ConditionalAction rules in display order
 * and returns the Set of visible item UUIDs.
 */
export function computeVisibleItemIds(
  checklist: Checklist,
  results: Record<string, FilledItemResult>
): Set<string> {
  const visible = new Set<string>();

  for (const block of checklist.blocks) {
    if (!evaluateCondition(block.conditionalAction, visible, results)) {
      continue;
    }
    for (const segment of block.segments) {
      if (!evaluateCondition(segment.conditionalAction, visible, results)) {
        continue;
      }
      for (const item of segment.items) {
        if (evaluateCondition(item.conditionalAction, visible, results)) {
          visible.add(item.id);
        }
      }
    }
  }

  return visible;
}
