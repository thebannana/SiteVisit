/**
 * src/app/api/integrations/voice/route.ts
 *
 * GET  /api/integrations/voice/token
 *   Returns a short-lived Gradium session token + WS URL for the client widget.
 *
 * POST /api/integrations/voice/transcript
 *   Accepts a voice transcript payload from the widget and returns a structured
 *   response (answered question or extracted voice_note EvidenceRefs).
 *
 * DEMO_FALLBACK: Returns synthetic tokens and echoes the transcript when
 * GRADIUM_API_KEY is absent or DEMO_FALLBACK=true.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isDemoMode(): boolean {
  return (
    process.env.DEMO_FALLBACK === "true" ||
    !process.env.GRADIUM_API_KEY ||
    process.env.GRADIUM_API_KEY.trim() === ""
  );
}

// ---------------------------------------------------------------------------
// GET /api/integrations/voice — returns session config for the widget
// ---------------------------------------------------------------------------

export async function GET() {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  if (isDemoMode()) {
    return NextResponse.json({
      wsUrl: "wss://demo.gradium.example/ws",
      token: `demo-token-${Date.now()}`,
      expiresInSeconds: 3600,
      demo: true,
    });
  }

  // Live Gradium: exchange API key for a short-lived session token
  try {
    const res = await fetch(
      `${process.env.GRADIUM_WS_URL?.replace("wss://", "https://").replace("ws://", "http://")}/v1/session`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.GRADIUM_API_KEY}`,
        },
        body: JSON.stringify({ ttl: 3600 }),
      }
    );

    if (!res.ok) {
      throw new Error(`Gradium session error: ${res.status} ${res.statusText}`);
    }

    const data = (await res.json()) as {
      token: string;
      expiresInSeconds?: number;
    };

    return NextResponse.json({
      wsUrl: process.env.GRADIUM_WS_URL,
      token: data.token,
      expiresInSeconds: data.expiresInSeconds ?? 3600,
      demo: false,
    });
  } catch (err) {
    console.error("[Voice/GET] Gradium session error, using demo fallback:", err);
    return NextResponse.json({
      wsUrl: "wss://demo.gradium.example/ws",
      token: `fallback-token-${Date.now()}`,
      expiresInSeconds: 3600,
      demo: true,
    });
  }
}

// ---------------------------------------------------------------------------
// POST /api/integrations/voice — process a transcript from the widget
// ---------------------------------------------------------------------------

const TranscriptSchema = z.object({
  transcript: z.string().min(1).max(4000),
  /** Current checklist state — missing item titles */
  missingItems: z.array(z.string()).optional(),
  /** Whether this is a question (needs an answer) or a note */
  intent: z.enum(["question", "note"]).default("note"),
  timestamp: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireUser(); // signed-in users only
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = TranscriptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid transcript" },
      { status: 400 }
    );
  }

  const { transcript, missingItems, intent, timestamp } = parsed.data;
  const ts = timestamp ?? new Date().toISOString();

  // DEMO_FALLBACK or question answering
  if (isDemoMode()) {
    if (intent === "question") {
      const demoAnswer = missingItems?.length
        ? `Sie haben noch ${missingItems.length} offene Punkte: ${missingItems.slice(0, 3).join(", ")}${missingItems.length > 3 ? " und weitere" : ""}.`
        : "Alles sieht gut aus – keine offenen Pflichtfelder erkannt.";

      return NextResponse.json({
        intent: "question",
        spokenReply: demoAnswer,
        voiceNotes: [],
        demo: true,
      });
    }

    // Note — wrap as voice_note EvidenceRef
    return NextResponse.json({
      intent: "note",
      spokenReply: null,
      voiceNotes: [{ type: "voice_note", timestamp: ts, quote: transcript }],
      demo: true,
    });
  }

  // Live Gradium NLU endpoint (non-WS for transcript processing)
  try {
    const gradiumBase = process.env.GRADIUM_WS_URL?.replace("wss://", "https://").replace("ws://", "http://");
    const res = await fetch(`${gradiumBase}/v1/nlu`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GRADIUM_API_KEY}`,
      },
      body: JSON.stringify({
        text: transcript,
        context: { missingItems, intent },
      }),
    });

    if (!res.ok) {
      throw new Error(`Gradium NLU error: ${res.status}`);
    }

    type GradiumNluResponse = {
      reply?: string;
      entities?: Array<{ type: string; value: string }>;
    };
    const nlu = (await res.json()) as GradiumNluResponse;

    return NextResponse.json({
      intent,
      spokenReply: nlu.reply ?? null,
      voiceNotes:
        intent === "note"
          ? [{ type: "voice_note", timestamp: ts, quote: transcript }]
          : [],
      entities: nlu.entities ?? [],
      demo: false,
    });
  } catch (err) {
    console.error("[Voice/POST] Gradium NLU error:", err);
    // Degrade gracefully
    return NextResponse.json({
      intent,
      spokenReply:
        intent === "question"
          ? "Sprachassistent vorübergehend nicht verfügbar."
          : null,
      voiceNotes:
        intent === "note"
          ? [{ type: "voice_note", timestamp: ts, quote: transcript }]
          : [],
      demo: true,
    });
  }
}
