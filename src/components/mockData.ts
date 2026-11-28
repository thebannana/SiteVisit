/**
 * Mock data for the Site Visit Copilot UI (Person 1).
 *
 * Mirrors `public/demo-data/checklist.example.en.json` and `CopilotRunResult` from `src/types/copilot.ts`
 * so the dashboard is fully interactive before `POST /api/pipeline/run` and the integration routes land.
 * Quotes are pulled live from the real transcripts by segment index, so they never drift from the demo data.
 */
import type { Checklist, ChecklistItem } from "@/types/checklist.types";
import type {
  CopilotRunResult,
  EvidenceRef,
  FilledItemResult,
  ItemStatus,
  PlannerFlag,
} from "@/types/copilot";
import checklistJson from "../../public/demo-data/checklist.example.en.json";
import transcript1 from "../../public/demo-data/transcript-1.json";
import transcript2 from "../../public/demo-data/transcript-2.json";
import transcript3 from "../../public/demo-data/transcript-3.json";

// ---------------------------------------------------------------------------------------------
// Transcripts & checklist

export type TranscriptSegment = { timeSeconds: number; speaker: string; text: string };
export type Transcript = { meetingName: string; segments: TranscriptSegment[] };

export const RAW_CHECKLIST = checklistJson as unknown as Checklist;

/**
 * The official example has no conditional logic, so for the demo we inject three realistic
 * `show` conditions to exercise the renderer. The pipeline (Person 2) still receives the original file.
 */
const DEMO_CONDITIONS: Record<string, { itemId: string; partId: string }> = {
  // Solar thermal photos only when "Is there a solar thermal system?" = Yes
  "4a8e978c-35ba-49ef-b311-dc0b423a03d7": {
    itemId: "1de0a7b5-efbc-484b-8b99-b7894753754a",
    partId: "1e25cf27-ece9-4fd2-9654-33b056c08c90",
  },
  // Existing PV details only when "Existing PV system" = Yes
  "f730f804-c238-4e42-aa2e-a58745297225": {
    itemId: "0c08e347-ba0f-481b-875a-622e45450818",
    partId: "3ce3e0ff-d955-4e79-ab40-d9734e8a7678",
  },
  // Scaffolding photos only when "Can scaffolding be put up?" = Yes
  "b3d365c5-3e1b-44f1-a790-d3f8cb089a81": {
    itemId: "bd6aa2b7-d067-4bd8-8f8b-f002d9411e13",
    partId: "72cf61ad-64b0-4b5b-bdcb-c8d599cfcc67",
  },
};

export function withDemoConditions(checklist: Checklist): Checklist {
  return {
    ...checklist,
    blocks: checklist.blocks.map((b) => ({
      ...b,
      segments: b.segments.map((s) => ({
        ...s,
        items: s.items.map((i): ChecklistItem => {
          const c = DEMO_CONDITIONS[i.id];
          if (!c || i.conditionalAction) return i;
          return {
            ...i,
            conditionalAction: {
              action: "show",
              condition: { type: "partFilled", filled: true, itemId: c.itemId, partId: c.partId },
            },
          };
        }),
      })),
    })),
  };
}

export const DEMO_CHECKLIST = withDemoConditions(RAW_CHECKLIST);

/** Item types that carry an answer (everything else is display-only or a signature). */
export const FILLABLE_TYPES = new Set(["Checkbox", "Radio", "Image", "Freetext"]);

export function allItems(checklist: Checklist): ChecklistItem[] {
  return checklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items));
}

// ---------------------------------------------------------------------------------------------
// Evidence helpers

export const img = (suffix: string) => `/demo-data/images/Gemini_Generated_Image_${suffix}.jpeg`;

function photo(suffix: string, caption: string, qualityIssues?: string[]): EvidenceRef {
  return {
    type: "photo",
    fileUrl: img(suffix),
    fileName: `Gemini_Generated_Image_${suffix}.jpeg`,
    caption,
    ...(qualityIssues ? { qualityIssues } : {}),
  };
}

function quoter(t: Transcript, consultantSpeakers: string[]) {
  return (index: number): EvidenceRef => {
    const s = t.segments[index];
    return {
      type: "transcript",
      segmentIndex: index,
      timeSeconds: s.timeSeconds,
      speaker: s.speaker,
      speakerRole: consultantSpeakers.includes(s.speaker) ? "Consultant" : "Homeowner",
      quote: s.text,
    };
  };
}

type Spec = {
  s: ItemStatus;
  c: number;
  v?: string | string[];
  img?: Record<string, string[]>;
  ev?: EvidenceRef[];
  conflict?: string;
  prompt?: string;
};

function buildItems(checklist: Checklist, specs: Record<string, Spec>): Record<string, FilledItemResult> {
  const out: Record<string, FilledItemResult> = {};
  for (const item of allItems(checklist)) {
    if (!FILLABLE_TYPES.has(item.type)) continue;
    const spec = specs[item.id];
    const title = item.title;
    if (!spec) {
      out[item.id] = {
        itemId: item.id,
        status: "missing",
        confidence: 0,
        evidence: [],
        missingPrompt: `Hi! For your site visit report we still need: "${title}". Could you reply with this info (or a photo)? Thank you!`,
      };
      continue;
    }
    out[item.id] = {
      itemId: item.id,
      status: spec.s,
      confidence: spec.c,
      value: spec.v,
      imageParts: spec.img,
      evidence: spec.ev ?? [],
      conflictNote: spec.conflict,
      missingPrompt:
        spec.prompt ??
        (spec.s === "missing"
          ? `Hi! For your site visit report we still need: "${title}". Could you reply with this info (or a photo)? Thank you!`
          : undefined),
    };
  }
  return out;
}

function stats(items: Record<string, FilledItemResult>, durationMs: number): CopilotRunResult["stats"] {
  const v = Object.values(items);
  return {
    filledCount: v.filter((i) => i.status === "filled" || i.status === "verified").length,
    missingCount: v.filter((i) => i.status === "missing").length,
    conflictCount: v.filter((i) => i.status === "conflict").length,
    durationMs,
  };
}

// ---------------------------------------------------------------------------------------------
// Visit 1 — Becker: heat pump + PV (transcript-1)

const t1 = transcript1 as Transcript;
const q1 = quoter(t1, ["Speaker 1"]);

const V1_SPECS: Record<string, Spec> = {
  // PV: Basic customer information
  "6c27d96c-a094-4a04-a792-66b929c22029": { s: "filled", c: 0.92, v: "9004bed8-4ef4-4be8-923c-41f18601075c", ev: [q1(222), q1(225)] },
  "b5e75f13-f2fc-4213-8877-e749616d3f8e": { s: "filled", c: 0.84, v: "5658cef7-0066-4811-9465-6be36adc046a", ev: [q1(236), q1(237)] },
  "9e6950c6-70b7-4121-acb7-f4a348826585": {
    s: "conflict",
    c: 0.62,
    v: "74500378-6d1d-4d7c-bfe3-ca2e3b15da79",
    ev: [q1(12), q1(294)],
    conflict:
      "Homeowner first said \"as soon as possible\" (0:55) but later committed to \"four, five, six months from now\" (26:50). Using the later, more deliberate statement.",
  },
  "b9ff8b42-c19f-4c29-977e-0a5eaaf41984": {
    s: "missing",
    c: 0.35,
    ev: [q1(290), q1(268)],
    prompt: "Hi Mr. Becker, quick follow-up from today's visit: have you already received a competing offer for the heat pump / PV? A short Yes/No is perfect. Thanks!",
  },
  "3a610b58-00e9-4a9f-8250-dfde30075803": {
    s: "filled",
    c: 0.88,
    v: "Backup power (island mode) is important to the customer. No dynamic electricity tariff. No wallbox for now (rides an e-bike). Wants ~10–11 kWp, not the whole roof.",
    ev: [q1(235), q1(41), q1(241), q1(225)],
  },
  // PV: Building and scaffolding
  "e38f2040-5ad2-462f-8bc6-6a44b1dc9762": {
    s: "missing",
    c: 0,
    prompt: "Hi Mr. Becker, one more question for the planners: is your house a listed building (heritage protection)? Thank you!",
  },
  "f2e029d6-2700-460b-b79b-1c1789c52e39": { s: "filled", c: 0.8, v: "bb8e651a-8ac4-492d-8c14-71aaee98c515", ev: [q1(143), q1(34)] },
  "bd6aa2b7-d067-4bd8-8f8b-f002d9411e13": { s: "filled", c: 0.9, v: "72cf61ad-64b0-4b5b-bdcb-c8d599cfcc67", ev: [q1(187), q1(189)] },
  "b3d365c5-3e1b-44f1-a790-d3f8cb089a81": {
    s: "filled",
    c: 0.86,
    img: { "806a352f-7026-44bc-9101-d8dc8f9bd449": [img("boe3nlboe3nlboe3"), img("pg4729pg4729pg47")] },
    ev: [photo("boe3nlboe3nlboe3", "Eaves side, level ground for scaffolding"), photo("pg4729pg4729pg47", "Passage between wall and hedge (~1.50 m)"), q1(189)],
  },
  "c492d8da-7a50-4054-b0ee-6a3420847abf": {
    s: "filled",
    c: 0.9,
    v: "Detached house built ~1958/59, formerly a three-family house now used as one home. ~250 m² living area + ~100 m² basement. Roof insulated (14–16 cm above rafters), basement ceiling insulated (~12 cm), walls not insulated.",
    ev: [q1(143), q1(61), q1(63), q1(81), q1(83)],
  },
  // PV: Roof planning
  "1aa2942f-cf3c-4dbc-bd41-354d75390a11": {
    s: "filled",
    c: 0.81,
    img: {
      "842e9534-7f80-452a-b4af-4f8159b44e9a": [img("x5hsetx5hsetx5hs"), img("6rqpx36rqpx36rqp")],
      "c917b002-098d-4a22-bc66-b1846b33a641": [img("89lk0k89lk0k89lk")],
    },
    ev: [
      photo("x5hsetx5hsetx5hs", "East roof face, concrete pan tiles"),
      photo("6rqpx36rqpx36rqp", "West roof face with dormer"),
      photo("89lk0k89lk0k89lk", "Garage flat roof — excluded from layout"),
      q1(207),
    ],
  },
  "faf31360-166e-49e0-b2e1-0448c2138fc5": {
    s: "filled",
    c: 0.9,
    v: "28° (drone measurement; initial visual estimate was ~25°)",
    ev: [q1(208), q1(210)],
  },
  "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b": {
    s: "conflict",
    c: 0.78,
    v: "60547455-9b00-432e-81f4-38548958e783",
    ev: [q1(211), q1(212), photo("ud0zlwud0zlwud0z", "Tile close-up: concrete Frankfurt pan")],
    conflict:
      "Homeowner believes the tiles are beaver tails, but the consultant (and the tile photo) identify concrete Frankfurt pan tiles. Consultant statement weighted higher.",
  },
  "8386b490-4831-4fd2-b8b1-2b2029872d15": {
    s: "filled",
    c: 0.88,
    img: { "a21f5534-2048-4635-9a47-4786677b58da": [img("ud0zlwud0zlwud0z")] },
    ev: [photo("ud0zlwud0zlwud0z", "Single roof tile, close-up"), q1(218)],
  },
  // PV: Meter cabinet
  "9b1143a1-f60c-4c6a-8344-c20a9f6817ee": {
    s: "filled",
    c: 0.74,
    img: { "fc1b7bf0-dd6a-4ac6-9c5e-d78966699ce5": [img("1l7ird1l7ird1l7i"), img("dojgfxdojgfxdojg")] },
    ev: [
      photo("1l7ird1l7ird1l7i", "Old meter cabinet, door open — 3 meter slots"),
      photo("dojgfxdojgfxdojg", "Meter cabinet retake", ["glare"]),
      q1(139),
      q1(140),
    ],
  },
  "9e18fc3f-02f8-4064-bc94-9179ee9393de": { s: "filled", c: 0.95, v: "b174a574-ffc1-40ec-9b8d-82e9fa590dd1", ev: [q1(156), q1(158)] },
  "adf45a2f-3f33-4c4f-a737-c1ea25e40034": {
    s: "missing",
    c: 0,
    prompt: "Hi Mr. Becker, could you send us a photo of the label inside your meter cabinet door (cabinet number)? Thanks a lot!",
  },
  // HP: Basic planning information
  "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a": {
    s: "filled",
    c: 0.93,
    v: ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb", "827fc899-04bc-45eb-856c-1256b88c168c"],
    ev: [q1(114), q1(116)],
  },
  "1de0a7b5-efbc-484b-8b99-b7894753754a": { s: "filled", c: 0.9, v: "7c454444-86a4-4995-8aac-2abdaa94133a", ev: [q1(23), q1(25)] },
  "aeea755f-d220-41f8-9175-f22d35fbc349": {
    s: "filled",
    c: 0.9,
    v: "160 L tank heated by the gas boiler (runs out with visitors). Attic shower room has its own electric instantaneous heater. Plan: hybrid tank (buffer + DHW).",
    ev: [q1(114), q1(116), q1(120), q1(121)],
  },
  // HP: Indoor technical feasibility
  "1c1070c9-1532-4fcd-bc3c-a12f0ea383b0": {
    s: "missing",
    c: 0.7,
    img: { "a154952f-5a94-4b6b-b528-904b8e5683f7": [img("2lwd9u2lwd9u2lwd")] },
    ev: [photo("2lwd9u2lwd9u2lwd", "Floor-standing gas boiler"), q1(109), q1(110), q1(112)],
    prompt: "Hi Mr. Becker, could you send a photo of the nameplate of your old gas boiler (behind the front flap)? Thank you!",
  },
  "4de79312-09c1-4786-af04-56ff91d32a12": {
    s: "filled",
    c: 0.95,
    v: "Narrowest point: basement door 72 cm wide × 192 cm high (frame). Stairs ~85 cm wide.",
    ev: [q1(99), q1(100)],
  },
  "7715652d-e2de-475b-9653-781ce74620f3": {
    s: "filled",
    c: 0.83,
    img: { "30ec4aa4-f3d4-4958-adc6-c342358069c9": [img("lzqddulzqddulzqd")] },
    ev: [photo("lzqddulzqddulzqd", "Boiler room — indoor unit replaces boiler"), q1(126)],
  },
  "409f7ad8-414c-4014-9461-a28450eae8d7": {
    s: "filled",
    c: 0.72,
    img: { "7f133743-6191-4ac3-8edb-3cdb1310937b": [img("ts3bdcts3bdcts3b")] },
    ev: [photo("ts3bdcts3bdcts3b", "Inside wall above window, core hole position"), q1(130), q1(132)],
  },
  "f2efc498-c270-4a19-8943-9f390c5c98c6": {
    s: "filled",
    c: 0.85,
    v: "Low ceiling: a standard buffer tank needs ~2.10 m → special low tank (+€715). Gas connection stays (cooking). Wood-fired tiled stove in living room. ~7 m pipe run included, €100 net per extra metre.",
    ev: [q1(105), q1(125), q1(77), q1(133)],
  },
  // HP: Outdoor technical feasibility
  "aaa8f15f-fa0b-41ec-bb58-486e92a2e8d9": {
    s: "filled",
    c: 0.87,
    img: { "1d850399-40ad-4972-ac1e-cdada9ff973c": [img("5cq8xi5cq8xi5cq8")] },
    ev: [photo("5cq8xi5cq8xi5cq8", "Garden location with surroundings"), q1(176)],
  },
  "5dd345d5-89fc-4db5-a60c-31599a7fdf5c": {
    s: "filled",
    c: 0.8,
    img: { "401c890e-5d90-461d-98ee-d9b7073abbb9": [img("djus69djus69djus")] },
    ev: [photo("djus69djus69djus", "Outside wall below boiler room window"), q1(171)],
  },
  "a2aa5384-bca5-49f5-8528-3055955fa440": { s: "filled", c: 0.88, v: "0fd29168-7a9e-402f-ad51-bdda3d772d14", ev: [q1(182)] },
  "ba7ef50f-a44a-41ce-8ed4-09bac0bfbce0": {
    s: "filled",
    c: 0.86,
    v: "Ground-mounted on a small new foundation in the garden (rhubarb bed moves). Ground is level. Quieter than a wall bracket.",
    ev: [q1(174), q1(183), q1(250)],
  },
  // Grid operator registration — PV
  "04111cdb-40ae-4417-a193-33ded8e28e7d": { s: "filled", c: 0.97, v: "17 March 1966", ev: [q1(317)] },
  "5b22bc4f-0c46-4db2-acca-80a4c1ad48a5": { s: "filled", c: 0.94, v: "38985898-169d-44b2-8b58-20e571e8765e", ev: [q1(163), q1(166)] },
  "0c08e347-ba0f-481b-875a-622e45450818": { s: "filled", c: 0.85, v: "92e943e4-8bda-4f45-8e41-292590318975", ev: [q1(228)] },
  "02312763-1094-45f4-89a8-7df62a843f2e": { s: "filled", c: 0.9, v: "1ESY1161204937", ev: [q1(150), q1(151)] },
  "28e68255-1c6f-4cec-93a1-f13444060f26": { s: "filled", c: 0.92, v: "Hallway, under the basement stairs", ev: [q1(136)] },
  "4e92c68d-178d-421d-bfe0-e730784e6feb": {
    s: "filled",
    c: 0.88,
    v: "Main: 1ESY1161204937 · Attic (guest rooms): 1EMH0015882306",
    ev: [q1(151), q1(155), q1(149)],
  },
  "95a7efc3-2acd-4307-a42a-d973f618f6bc": { s: "filled", c: 0.84, v: "a26318e2-382e-40e9-a795-680e89ef7f04", ev: [q1(78), q1(143)] },
  "bbb6898c-dffd-44d9-8e06-a42e5643d9de": { s: "filled", c: 0.9, v: "b80281f3-482d-4baa-8ea5-0c14f78bcadc", ev: [q1(150)] },
  "c72e7218-9c14-4299-84a9-f85a80aee8dc": { s: "filled", c: 0.9, v: "79565e30-ddba-4d23-8c30-919750cdd168", ev: [q1(158)] },
  "2541a74d-d6fb-4c29-b866-1a159bdac688": {
    s: "conflict",
    c: 0.58,
    img: { "99f5a523-c637-4204-a0f9-2b7cf5a1cb3f": [img("r6syotr6syotr6sy"), img("7fn4l17fn4l17fn4")] },
    ev: [photo("r6syotr6syotr6sy", "Meter display 1.8.0"), photo("7fn4l17fn4l17fn4", "Meter display, cropped", ["cropped"]), q1(153)],
    conflict:
      "Consultant read 1.8.0 = 37,906 kWh aloud, but the meter photo shows 48,312.7 kWh. Possibly the attic meter was photographed — please verify which meter this is.",
  },
  "2dd18f63-5bfd-474b-81d0-f7a8f4ebc287": {
    s: "filled",
    c: 0.8,
    img: { "d9ccf6b2-9ec7-43bb-b41a-c7a26471bcd0": [img("jqbxgmjqbxgmjqbx")] },
    ev: [photo("jqbxgmjqbxgmjqbx", "Service connection box, 3×35 A"), q1(162)],
  },
  "c53e0089-f574-4d16-87e6-12e4046ac946": {
    s: "missing",
    c: 0,
    ev: [q1(318)],
    prompt: "Hi Mr. Becker, please fill in and send back the power of attorney for the grid operator that came with your offer. A photo is fine. Thank you!",
  },
  "148134d0-069e-402e-8098-3799af32c279": {
    s: "filled",
    c: 0.7,
    v: ["35835be6-be60-4433-9ec5-3ddcecf98151", "5285d876-f281-4c9c-b3be-25b1d48851c6"],
    ev: [photo("dojgfxdojgfxdojg", "Glare detected on meter cabinet photo", ["glare"])],
  },
  // Grid operator registration — Heat pump
  "6e3005da-1499-4a57-91de-79d6f15719b5": { s: "filled", c: 0.97, v: "17 March 1966", ev: [q1(317)] },
  "493519fa-c6eb-463f-bc3b-1585317f8716": { s: "filled", c: 0.94, v: "9e12a18f-4a87-439c-832d-68523f0de05f", ev: [q1(166)] },
  "8d990f28-3dc4-43fc-9476-e34b06c5bb4f": { s: "filled", c: 0.9, v: "1ESY1161204937", ev: [q1(151)] },
  "56a5c6e3-8b48-4181-9015-1ba7b54b6282": { s: "filled", c: 0.92, v: "Hallway, under the basement stairs", ev: [q1(136)] },
  "3f99f655-a4fe-4fc8-87d0-411c9d5083c7": { s: "filled", c: 0.9, v: "5770760e-0531-43c7-93b8-356842e7e52e", ev: [q1(166), q1(167)] },
  "8725cdfd-dd2a-4a6f-8de6-a927291132ab": {
    s: "conflict",
    c: 0.58,
    img: { "c2cc9f8f-e808-45d9-aae5-762d7e284408": [img("r6syotr6syotr6sy")] },
    ev: [photo("r6syotr6syotr6sy", "Meter display 1.8.0"), q1(153)],
    conflict: "Spoken reading 37,906 kWh vs. 48,312.7 kWh on the photo.",
  },
  "025b3032-678d-4113-828c-ac733e37f1cf": {
    s: "filled",
    c: 0.7,
    v: ["8ed0718b-6f99-4a57-8aec-2f66ed9cc929", "8f369a04-5f66-48b9-8057-c1a2df69dd73"],
    ev: [photo("dojgfxdojgfxdojg", "Glare detected", ["glare"])],
  },
};

const V1_FLAGS: PlannerFlag[] = [
  {
    id: "v1-meter",
    level: "high",
    category: "meter_cabinet",
    title: "Meter cabinet must be replaced (≈ €3,500)",
    description:
      "Old cabinet from the former three-family house: no space for PV, old fuses, two active meters (main + attic) that must be merged. Will not pass the grid operator as-is.",
    evidence: [photo("1l7ird1l7ird1l7i", "Old meter cabinet, 3 slots"), q1(156), q1(149)],
    regulationCheck: {
      summary:
        "Grid connection in Germany requires meter cabinets to comply with the low-voltage technical connection rules (TAR Niederspannung, VDE-AR-N 4100) when adding generation such as PV.",
      sourceTitle: "VDE FNN — TAR Niederspannung (VDE-AR-N 4100)",
      sourceUrl: "https://www.vde.com/de/fnn/arbeitsgebiete/tar/tar-niederspannung",
    },
  },
  {
    id: "v1-dims",
    level: "medium",
    category: "dimensions",
    title: "Tight basement access & low ceiling",
    description:
      "Basement door is 72 × 192 cm; standard buffer tank needs ~2.10 m standing height → special low tank (+€715) must be planned.",
    evidence: [q1(100), q1(105)],
  },
  {
    id: "v1-14a",
    level: "medium",
    category: "grid_rules",
    title: "§ 14a EnWG — Module 1 chosen, no separate HP meter",
    description: "Customer chose the flat grid-fee discount (Module 1). Heat pump must be registered as a controllable consumer.",
    evidence: [q1(163), q1(166)],
    regulationCheck: {
      summary:
        "§ 14a EnWG requires controllable consumption devices (heat pumps, wallboxes) to be controllable by the grid operator in exchange for reduced grid fees.",
      sourceTitle: "§ 14a EnWG — gesetze-im-internet.de",
      sourceUrl: "https://www.gesetze-im-internet.de/enwg_2005/__14a.html",
    },
  },
  {
    id: "v1-heat",
    level: "low",
    category: "heating",
    title: "Existing boiler undersized — full heat-load calc required",
    description: "Vaillant 2004, 24 kW for ~250 m² uninsulated walls. Rough estimate 17.8 kW → planning with 19 kW unit.",
    evidence: [q1(112), q1(87), q1(89)],
  },
];

// ---------------------------------------------------------------------------------------------
// Visit 2 — PV, battery & heat pump with existing solar thermal (transcript-2)

const t2 = transcript2 as Transcript;
const q2 = quoter(t2, ["Speaker 1"]);

const V2_SPECS: Record<string, Spec> = {
  "6c27d96c-a094-4a04-a792-66b929c22029": { s: "filled", c: 0.86, v: "7c0e8c64-0a1e-4bd0-8cd9-d630a13a38e8", ev: [q2(267), q2(269)] },
  "b5e75f13-f2fc-4213-8877-e749616d3f8e": { s: "filled", c: 0.9, v: "5658cef7-0066-4811-9465-6be36adc046a", ev: [q2(271), q2(276)] },
  "9e6950c6-70b7-4121-acb7-f4a348826585": { s: "filled", c: 0.88, v: "eae19f44-81c0-46d8-8bcd-831f99cff499", ev: [q2(312), q2(315), q2(318)] },
  "3a610b58-00e9-4a9f-8250-dfde30075803": {
    s: "filled",
    c: 0.85,
    v: "Wants one integrated system / one app. Backup power, 11 kW wallbox, battery (10–15 kWh), dynamic tariff.",
    ev: [q2(276), q2(275), q2(277), q2(258)],
  },
  "e38f2040-5ad2-462f-8bc6-6a44b1dc9762": { s: "filled", c: 0.95, v: "5f14b66f-ab89-4d37-acaa-bddc0666d4fd", ev: [q2(16), q2(17)] },
  "bd6aa2b7-d067-4bd8-8f8b-f002d9411e13": { s: "filled", c: 0.88, v: "72cf61ad-64b0-4b5b-bdcb-c8d599cfcc67", ev: [q2(92), q2(93)] },
  "b3d365c5-3e1b-44f1-a790-d3f8cb089a81": {
    s: "filled",
    c: 0.8,
    img: { "806a352f-7026-44bc-9101-d8dc8f9bd449": [img("qej4l7qej4l7qej4")] },
    ev: [photo("qej4l7qej4l7qej4", "Front pavement, ~2 m wide"), q2(96)],
  },
  "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b": { s: "filled", c: 0.72, v: "1b6d6905-c58b-4505-88e7-330c4eeaa753", ev: [q2(63), photo("qsucfrqsucfrqsuc", "Beaver tail tiles on dormer")] },
  "8386b490-4831-4fd2-b8b1-2b2029872d15": {
    s: "filled",
    c: 0.9,
    img: { "a21f5534-2048-4635-9a47-4786677b58da": [img("n3dyrxn3dyrxn3dy")] },
    ev: [photo("n3dyrxn3dyrxn3dy", "Spare beaver tail tile"), q2(104)],
  },
  "1aa2942f-cf3c-4dbc-bd41-354d75390a11": {
    s: "filled",
    c: 0.76,
    img: { "842e9534-7f80-452a-b4af-4f8159b44e9a": [img("g965f0g965f0g965")], "c917b002-098d-4a22-bc66-b1846b33a641": [img("n1y805n1y805n1y8")] },
    ev: [photo("g965f0g965f0g965", "Main roof faces"), photo("n1y805n1y805n1y8", "Solar thermal collectors (west)")],
  },
  "9b1143a1-f60c-4c6a-8344-c20a9f6817ee": {
    s: "filled",
    c: 0.9,
    img: { "fc1b7bf0-dd6a-4ac6-9c5e-d78966699ce5": [img("sevd9xsevd9xsevd")] },
    ev: [photo("sevd9xsevd9xsevd", "Meter cabinet (2000), free slot"), q2(110)],
  },
  "9e18fc3f-02f8-4064-bc94-9179ee9393de": { s: "filled", c: 0.82, v: "bdde3552-a080-4c8b-a9b9-3a5f892b9e06", ev: [q2(110)] },
  "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a": { s: "filled", c: 0.9, v: ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb"], ev: [q2(154)] },
  "1de0a7b5-efbc-484b-8b99-b7894753754a": { s: "filled", c: 0.97, v: "1e25cf27-ece9-4fd2-9654-33b056c08c90", ev: [q2(13), q2(70)] },
  "4a8e978c-35ba-49ef-b311-dc0b423a03d7": {
    s: "filled",
    c: 0.88,
    img: { "755742a1-44b7-4967-87e8-8d4a28a44bd9": [img("n1y805n1y805n1y8")] },
    ev: [photo("n1y805n1y805n1y8", "Two rows of solar thermal collectors"), q2(70)],
  },
  "aeea755f-d220-41f8-9175-f22d35fbc349": {
    s: "filled",
    c: 0.86,
    v: "300 L solar tank under the stairs + 200 L in the oil boiler. New system: 300 L DHW tank + 80 L buffer.",
    ev: [q2(154), q2(155)],
  },
  "4de79312-09c1-4786-af04-56ff91d32a12": {
    s: "conflict",
    c: 0.6,
    v: "Door 76 × 185 cm (indoor unit 60 cm wide fits). Only 12 cm left between pipe channel and door.",
    ev: [q2(171), q2(176)],
    conflict: "Consultant says the unit fits through the 76 cm door, homeowner says only 12 cm clearance next to the channel. Needs on-site re-measure.",
  },
  "1c1070c9-1532-4fcd-bc3c-a12f0ea383b0": {
    s: "filled",
    c: 0.84,
    img: { "a154952f-5a94-4b6b-b528-904b8e5683f7": [img("xue694xue694xue6")], "02baa8c8-cfca-40e3-a872-f7e2c1b1221e": [img("z587n9z587n9z587")] },
    ev: [photo("xue694xue694xue6", "Oil low-temperature boiler"), photo("z587n9z587n9z587", "Boiler nameplate area", ["dark"]), q2(143)],
  },
  "a2aa5384-bca5-49f5-8528-3055955fa440": { s: "filled", c: 0.8, v: "0fd29168-7a9e-402f-ad51-bdda3d772d14", ev: [q2(199), q2(200)] },
  "5b22bc4f-0c46-4db2-acca-80a4c1ad48a5": { s: "filled", c: 0.93, v: "38985898-169d-44b2-8b58-20e571e8765e", ev: [q2(134), q2(135)] },
  "02312763-1094-45f4-89a8-7df62a843f2e": { s: "filled", c: 0.88, v: "1ESY1161842907", ev: [q2(118)] },
  "bbb6898c-dffd-44d9-8e06-a42e5643d9de": { s: "filled", c: 0.9, v: "b80281f3-482d-4baa-8ea5-0c14f78bcadc", ev: [q2(115)] },
  "c72e7218-9c14-4299-84a9-f85a80aee8dc": { s: "filled", c: 0.85, v: "79565e30-ddba-4d23-8c30-919750cdd168", ev: [q2(126), q2(128)] },
  "0c08e347-ba0f-481b-875a-622e45450818": { s: "filled", c: 0.9, v: "92e943e4-8bda-4f45-8e41-292590318975", ev: [q2(82)] },
};

const V2_FLAGS: PlannerFlag[] = [
  {
    id: "v2-oil",
    level: "high",
    category: "heating",
    title: "Oil tanks must be emptied & removed before battery install",
    description: "Battery and inverter are planned for the tank room. Oil must be pumped out (customer wants to reuse it) and tanks disposed of first.",
    evidence: [q2(151), q2(152), q2(163)],
  },
  {
    id: "v2-dims",
    level: "medium",
    category: "dimensions",
    title: "Pipe route 20–25 m with sandstone walls 50–60 cm",
    description: "Outdoor unit in the back yard, 12–15 m away; with corners 20–25 m of pipe. Core drilling through sandstone + 25 cm concrete underpinning.",
    evidence: [q2(173), q2(174), q2(187)],
  },
  {
    id: "v2-grid",
    level: "low",
    category: "grid_rules",
    title: "Merge two meters into one; § 14a Module 1",
    description: "Two meters in the cabinet; merging is required so the whole house benefits from PV.",
    evidence: [q2(112), q2(115), q2(134)],
    regulationCheck: {
      summary: "§ 14a EnWG Module 1 grants a flat grid-fee reduction for controllable heat pumps without a separate meter.",
      sourceTitle: "§ 14a EnWG — gesetze-im-internet.de",
      sourceUrl: "https://www.gesetze-im-internet.de/enwg_2005/__14a.html",
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Visit 3 — Oil → heat pump, mid-terrace (transcript-3)

const t3 = transcript3 as Transcript;
const q3 = quoter(t3, ["Speaker 1"]);

const V3_SPECS: Record<string, Spec> = {
  "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a": {
    s: "filled",
    c: 0.88,
    v: ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb", "827fc899-04bc-45eb-856c-1256b88c168c"],
    ev: [q3(26), q3(143)],
  },
  "1de0a7b5-efbc-484b-8b99-b7894753754a": { s: "filled", c: 0.96, v: "1e25cf27-ece9-4fd2-9654-33b056c08c90", ev: [q3(26), q3(28)] },
  "4a8e978c-35ba-49ef-b311-dc0b423a03d7": {
    s: "missing",
    c: 0,
    prompt: "Hello! Could you send us a photo of the solar tube collectors on your roof, taken from outside? Thank you!",
  },
  "aeea755f-d220-41f8-9175-f22d35fbc349": {
    s: "filled",
    c: 0.87,
    v: "300 L solar tank with two coils, fed by tube collectors (since 2005). Since April hot water comes only from the collectors. Small instantaneous heater upstairs.",
    ev: [q3(40), q3(80), q3(143)],
  },
  "4de79312-09c1-4786-af04-56ff91d32a12": { s: "filled", c: 0.93, v: "Boiler room door 71 cm wide × 198 cm high; lowest point is the beam on the stairs.", ev: [q3(68), q3(70)] },
  "1c1070c9-1532-4fcd-bc3c-a12f0ea383b0": {
    s: "filled",
    c: 0.82,
    img: { "a154952f-5a94-4b6b-b528-904b8e5683f7": [img("y6e1xey6e1xey6e1")], "02baa8c8-cfca-40e3-a872-f7e2c1b1221e": [img("lvx4omlvx4omlvx4")] },
    ev: [photo("y6e1xey6e1xey6e1", "Viessmann oil boiler + solar tank"), q3(73), q3(75)],
  },
  "7715652d-e2de-475b-9653-781ce74620f3": {
    s: "filled",
    c: 0.8,
    img: { "30ec4aa4-f3d4-4958-adc6-c342358069c9": [img("b30evsb30evsb30e")] },
    ev: [photo("b30evsb30evsb30e", "Boiler room, front wall"), q3(89)],
  },
  "a2aa5384-bca5-49f5-8528-3055955fa440": {
    s: "conflict",
    c: 0.66,
    v: "4039a434-bbc9-4785-9ec3-6a8913f91df2",
    ev: [q3(167), q3(169)],
    conflict: "Homeowner estimated \"six metres at least\"; the consultant measured 3.60 m to the neighbour's kitchen window.",
  },
  "faf31360-166e-49e0-b2e1-0448c2138fc5": {
    s: "conflict",
    c: 0.74,
    v: "35° (roofer's invoice)",
    ev: [q3(187), q3(285)],
    conflict: "Homeowner first recalled 40° from the roofer; the roofer's invoice later states 35°. Using the document.",
  },
  "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b": { s: "filled", c: 0.85, v: "002aefcd-8cca-4587-98d2-43b3e3318e6a", ev: [q3(189)] },
  "6e3005da-1499-4a57-91de-79d6f15719b5": { s: "filled", c: 0.9, v: "11 February 1946", ev: [q3(254)] },
  "493519fa-c6eb-463f-bc3b-1585317f8716": { s: "filled", c: 0.9, v: "9e12a18f-4a87-439c-832d-68523f0de05f", ev: [q3(255), q3(256)] },
  "562091a5-de37-4c4a-93a9-500f85b53a52": { s: "filled", c: 0.92, v: "73415cdb-b550-4a6c-b08d-eb00c9551c05", ev: [q3(259)] },
  "8d990f28-3dc4-43fc-9476-e34b06c5bb4f": { s: "filled", c: 0.8, v: "1ITR0057214869", ev: [q3(126)] },
  "56a5c6e3-8b48-4181-9015-1ba7b54b6282": { s: "filled", c: 0.85, v: "Cellar hallway", ev: [q3(254)] },
  "3f99f655-a4fe-4fc8-87d0-411c9d5083c7": { s: "filled", c: 0.9, v: "5770760e-0531-43c7-93b8-356842e7e52e", ev: [q3(256), q3(259)] },
  "8725cdfd-dd2a-4a6f-8de6-a927291132ab": {
    s: "filled",
    c: 0.78,
    img: { "c2cc9f8f-e808-45d9-aae5-762d7e284408": [img("a7y88la7y88la7y8")] },
    ev: [photo("a7y88la7y88la7y8", "Ferraris meter (spinning disc)"), q3(121), q3(126)],
  },
};

const V3_FLAGS: PlannerFlag[] = [
  {
    id: "v3-asbestos",
    level: "high",
    category: "asbestos",
    title: "Possible asbestos-cement sheets detected in photos",
    description: "Vision triage flagged corrugated fibre-cement sheets on an outbuilding roof. Not discussed in the conversation — confirm before any drilling or roof work.",
    evidence: [photo("j2dsl7j2dsl7j2ds", "Corrugated fibre-cement roof", ["possible_asbestos"])],
    regulationCheck: {
      summary: "Work on asbestos-containing materials is regulated by TRGS 519 and requires specialist, certified contractors.",
      sourceTitle: "BAuA — TRGS 519 Asbestos",
      sourceUrl: "https://www.baua.de/DE/Angebote/Regelwerk/TRGS/TRGS-519.html",
    },
  },
  {
    id: "v3-noise",
    level: "medium",
    category: "dimensions",
    title: "Outdoor unit only 3.6 m from neighbour's kitchen window",
    description: "Mid-terrace house; noise limits at the nearest window must be checked for the planned 6 kW unit.",
    evidence: [q3(166), q3(169), photo("63anpk63anpk63an", "Front garden, proposed location")],
    regulationCheck: {
      summary: "TA Lärm sets night-time immission limits at neighbouring windows (e.g. 35–40 dB(A) in residential areas).",
      sourceTitle: "TA Lärm — Verwaltungsvorschriften im Internet",
      sourceUrl: "https://www.verwaltungsvorschriften-im-internet.de/bsvwvbund_26081998_IG19980826.htm",
    },
  },
  {
    id: "v3-meter",
    level: "low",
    category: "meter_cabinet",
    title: "Old Ferraris meter — cabinet may need upgrade",
    description: "Single old electromechanical meter; cabinet condition uncertain.",
    evidence: [q3(121), photo("a7y88la7y88la7y8", "Ferraris meter")],
  },
];

// ---------------------------------------------------------------------------------------------
// Preset visits

export type PresetVisit = {
  id: string;
  label: string;
  customer: string;
  subtitle: string;
  transcript: Transcript;
  photoCount: number;
};

export const PRESET_VISITS: PresetVisit[] = [
  { id: "visit-1", label: "Visit 1", customer: "Becker", subtitle: t1.meetingName, transcript: t1, photoCount: 22 },
  { id: "visit-2", label: "Visit 2", customer: "Oil + solar thermal", subtitle: t2.meetingName, transcript: t2, photoCount: 14 },
  { id: "visit-3", label: "Visit 3", customer: "Mid-terrace", subtitle: t3.meetingName, transcript: t3, photoCount: 11 },
];

function makeResult(
  runId: string,
  specs: Record<string, Spec>,
  flags: PlannerFlag[],
  unassigned: CopilotRunResult["unassignedPhotos"],
  durationMs: number,
): CopilotRunResult {
  const items = buildItems(DEMO_CHECKLIST, specs);
  return { runId, checklistTemplate: DEMO_CHECKLIST, items, flags, unassignedPhotos: unassigned, stats: stats(items, durationMs) };
}

export function mockResultForVisit(visitId: string): CopilotRunResult {
  const runId = `mock-${visitId}-${Date.now().toString(36)}`;
  if (visitId === "visit-2") {
    return makeResult(runId, V2_SPECS, V2_FLAGS, [{ fileUrl: img("lqvh9llqvh9llqvh"), fileName: "Gemini_Generated_Image_lqvh9llqvh9llqvh.jpeg", caption: "Wallbox in garage (no matching slot)" }], 41800);
  }
  if (visitId === "visit-3") {
    return makeResult(runId, V3_SPECS, V3_FLAGS, [{ fileUrl: img("vytndzvytndzvytn"), fileName: "Gemini_Generated_Image_vytndzvytndzvytn.jpeg", caption: "Instantaneous water heater (bathroom)" }], 37200);
  }
  return makeResult(
    runId,
    V1_SPECS,
    V1_FLAGS,
    [
      { fileUrl: img("fyapcnfyapcnfyap"), fileName: "Gemini_Generated_Image_fyapcnfyapcnfyap.jpeg", caption: "House front — blurry, retake suggested" },
      { fileUrl: img("2ev91n2ev91n2ev9"), fileName: "Gemini_Generated_Image_2ev91n2ev91n2ev9.jpeg", caption: "Street view" },
      { fileUrl: img("o3qo1so3qo1so3qo"), fileName: "Gemini_Generated_Image_o3qo1so3qo1so3qo.jpeg", caption: "Garden corner (no matching slot)" },
    ],
    46300,
  );
}

/** Fallback for a custom (dropped) checklist: everything fillable is marked missing — never invented. */
export function mockResultForChecklist(checklist: Checklist): CopilotRunResult {
  const items = buildItems(checklist, {});
  return {
    runId: `mock-custom-${Date.now().toString(36)}`,
    checklistTemplate: checklist,
    items,
    flags: [],
    unassignedPhotos: [],
    stats: stats(items, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Analytics (fallback until GET /api/integrations/analytics lands)

export type AnalyticsPayload = {
  source: "clickhouse" | "mock";
  kpis: {
    totalRuns: number;
    avgDurationMs: number;
    avgFillRate: number; // 0..1
    conflictsCaught: number;
    smsSent: number;
    minutesSavedPerVisit: number;
  };
  stageLatency: { stage: string; p50Ms: number; p95Ms: number }[];
  evalByVisit: { visitId: string; label: string; precision: number; recall: number; fillRate: number }[];
  fieldAccuracy: { category: string; accuracy: number; samples: number }[];
  recentRuns: { runId: string; visitId: string; at: string; durationMs: number; filled: number; missing: number; conflicts: number }[];
};

export const MOCK_ANALYTICS: AnalyticsPayload = {
  source: "mock",
  kpis: { totalRuns: 128, avgDurationMs: 42100, avgFillRate: 0.78, conflictsCaught: 57, smsSent: 23, minutesSavedPerVisit: 34 },
  stageLatency: [
    { stage: "Vision Triage", p50Ms: 14200, p95Ms: 21800 },
    { stage: "Transcript Extractor", p50Ms: 11800, p95Ms: 17400 },
    { stage: "Cross-Check & Schema Mapper", p50Ms: 9600, p95Ms: 14100 },
    { stage: "Tavily + ClickHouse", p50Ms: 4100, p95Ms: 7900 },
  ],
  evalByVisit: [
    { visitId: "visit-1", label: "Visit 1 · Becker", precision: 0.93, recall: 0.84, fillRate: 0.81 },
    { visitId: "visit-2", label: "Visit 2 · Oil + solar", precision: 0.9, recall: 0.79, fillRate: 0.74 },
    { visitId: "visit-3", label: "Visit 3 · Mid-terrace", precision: 0.91, recall: 0.76, fillRate: 0.7 },
  ],
  fieldAccuracy: [
    { category: "Radio", accuracy: 0.92, samples: 186 },
    { category: "Checkbox", accuracy: 0.88, samples: 64 },
    { category: "Freetext", accuracy: 0.81, samples: 141 },
    { category: "Image slots", accuracy: 0.86, samples: 203 },
  ],
  recentRuns: [
    { runId: "run-7f2a", visitId: "visit-1", at: "2026-11-28T14:12:00Z", durationMs: 46300, filled: 41, missing: 6, conflicts: 4 },
    { runId: "run-7e91", visitId: "visit-2", at: "2026-11-28T13:48:00Z", durationMs: 41800, filled: 24, missing: 25, conflicts: 1 },
    { runId: "run-7d04", visitId: "visit-3", at: "2026-11-28T13:20:00Z", durationMs: 37200, filled: 15, missing: 33, conflicts: 2 },
    { runId: "run-7b6c", visitId: "visit-1", at: "2026-11-28T11:55:00Z", durationMs: 52800, filled: 39, missing: 8, conflicts: 4 },
  ],
};
