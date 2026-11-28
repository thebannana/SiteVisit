import { z } from "zod";

const conditionalAction = z.object({
  action: z.enum(["show", "hide"]),
  condition: z.object({
    type: z.literal("partFilled"),
    filled: z.boolean(),
    itemId: z.string().min(1),
    partId: z.string().min(1),
  }),
});

const item = z
  .object({
    id: z.string().min(1).max(100),
    type: z.enum([
      "Checkbox",
      "Radio",
      "Image",
      "Freetext",
      "Signature",
      "Title",
      "Description",
      "PlannedLayout",
      "Datasheets",
      "ComponentList",
      "CircuitPlan",
    ]),
    conditionalAction: conditionalAction.optional(),
    parts: z.array(z.object({ id: z.string().min(1).max(100) }).passthrough()).optional(),
  })
  .passthrough()
  .refine((it) => !["Checkbox", "Radio", "Image"].includes(it.type) || Array.isArray(it.parts), {
    message: "Checkbox, Radio and Image items need parts[].",
  });

const section = {
  name: z.string().max(300),
  textColor: z.string().max(50).optional(),
  backgroundColor: z.string().max(50).optional(),
  conditionalAction: conditionalAction.optional(),
};

/** Structural validation of a Reonic checklist (item-specific fields pass through). */
export const checklistSchema = z.object({
  name: z.string().max(300).optional(),
  type: z.string().min(1).max(100),
  blocks: z
    .array(
      z
        .object({
          ...section,
          segments: z.array(z.object({ ...section, items: z.array(item).max(500) }).passthrough()).max(200),
        })
        .passthrough(),
    )
    .min(1, "A checklist needs at least one block.")
    .max(100),
});

export const transcriptSchema = z.object({
  meetingName: z.string().max(300).optional(),
  segments: z
    .array(z.object({ timeSeconds: z.number().min(0), speaker: z.string().max(100), text: z.string().max(10000) }))
    .max(10000),
});

export const voiceNotesSchema = z.array(z.object({ timestamp: z.string().max(100), quote: z.string().max(5000) })).max(500);
