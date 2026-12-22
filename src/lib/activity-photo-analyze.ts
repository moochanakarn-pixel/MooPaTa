import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { parseBestSpeedMs, type ParsedActivity } from "./activity-import-parse";
import { LOGGABLE_ACTIVITY_TYPES } from "./activity-types";

// Vision analysis of a workout-summary screenshot (Huawei Health, Apple
// Health, Garmin, Zepp, ...) — same architecture as food's analyze-photo
// path (food-photo-analyze.ts): calls Claude directly from the server,
// unlike the paste-based "นำเข้าจาก AI" flow (activity-import-parse.ts/
// log-activity-form.tsx's AI_PROMPT_TEMPLATE) which asks the user to copy a
// prompt to their own AI chat account and paste the answer back. A
// screenshot has no text for the user to copy, so the server has to hold
// the API key and do the vision call itself — this is the second place in
// the app (after food) that costs the app owner real money per use, not
// the user's own AI account.
const MODEL = "claude-haiku-5-5"; // same simple-extraction task as food's photo analysis — low effort is the sweet spot

const ActivityPhotoSetSchema = z.object({
  reps: z.number().describe("จำนวนครั้งที่ทำในเซ็ทนี้"),
  weightKg: z.number().nullable().describe("น้ำหนักที่ยกในเซ็ทนี้ หน่วยกิโลกรัม — null ถ้ารูปไม่ได้บอกน้ำหนักไว้ (เช่น ท่า bodyweight หรือนาฬิกาที่นับได้แค่จำนวนครั้ง)"),
  rpe: z.number().nullable().describe("RPE ของเซ็ทนี้ (1-10, ครึ่งจุดได้เช่น 7.5) — null ถ้ารูปไม่ได้บอกไว้ ห้ามเดาเติมเอง"),
});

const ActivityPhotoExerciseSchema = z.object({
  name: z.string().describe("ชื่อท่าออกกำลังกาย"),
  notes: z
    .string()
    .nullable()
    .describe(
      "หมายเหตุสำหรับท่านี้โดยเฉพาะ — ใส่เฉพาะตอนรูปมีข้อความที่ผู้ใช้เขียนไว้เองจริง ๆ (เช่น ภาพถ่ายสมุดบันทึกที่จดความรู้สึก/สิ่งที่ควรปรับ) ห้ามเดาเติมเองจากภาพสรุปของนาฬิกา — null ถ้าไม่มี"
    ),
  sets: z.array(ActivityPhotoSetSchema),
});

// Matches ParsedActivity's shape closely, except maxSpeedMs is split into
// bestPaceRaw (the exact text shown in the photo, e.g. "5:30" or "25.3")
// rather than asking the model to convert units itself — same reasoning
// activity-import-parse.ts's BEST_PACE_LINE/parseBestSpeedMs already
// documents: whether that text means "mm:ss per km" or a plain km/h number
// depends on `type`, and a vision model converting units itself is exactly
// the kind of silent-unit-mistake risk that function was written to avoid.
// Converted server-side via the same parseBestSpeedMs() the paste-based
// import path uses, once `type` is known.
const ActivityPhotoAnalysisSchema = z.object({
  type: z.enum(LOGGABLE_ACTIVITY_TYPES).nullable().describe("ประเภทกิจกรรม — null ถ้าดูจากรูปไม่ออกว่าเป็นกิจกรรมอะไร"),
  durationMin: z.number().nullable().describe("ระยะเวลารวม หน่วยนาที"),
  distanceKm: z.number().nullable().describe("ระยะทางรวม หน่วยกิโลเมตร — null ถ้าไม่มี (เช่น เวทเทรนนิ่ง)"),
  calories: z.number().nullable().describe("แคลอรี่ที่เผาผลาญ หน่วย kcal"),
  avgHeartRate: z.number().nullable().describe("อัตราการเต้นหัวใจเฉลี่ย หน่วย bpm"),
  maxHeartRate: z.number().nullable().describe("อัตราการเต้นหัวใจสูงสุด หน่วย bpm"),
  avgCadence: z.number().nullable().describe("เคเดนซ์เฉลี่ย — ก้าวต่อนาทีถ้าวิ่ง/เดิน, รอบขาต่อนาทีถ้าปั่นจักรยาน"),
  bestPaceRaw: z
    .string()
    .nullable()
    .describe(
      'เพซ/ความเร็วที่ดีที่สุดของครั้งนี้ อ่านตามที่รูปโชว์ตรง ๆ — ถ้าวิ่งหรือว่ายน้ำให้เป็น "นาที:วินาที" เป๊ะ (เช่น "5:30"), ถ้ากิจกรรมอื่นให้เป็นตัวเลขกม./ชม. ล้วน — null ถ้าไม่มี'
    ),
  rpe: z.number().nullable().describe("RPE รวมทั้งครั้ง (1-10, ครึ่งจุดได้) ถ้ารูปมีบอกไว้ — null ถ้าไม่มี"),
  notes: z
    .string()
    .nullable()
    .describe(
      "สรุปข้อมูลอื่นที่เห็นในรูปแต่ไม่ตรงกับช่องไหนข้างบนเป็นประโยคสั้น ๆ บรรทัดเดียว เช่น Training Effect, VO2max, โซนหัวใจ, กล้ามเนื้อที่ใช้ — null ถ้าไม่มีข้อมูลอื่น"
    ),
  exercises: z
    .array(ActivityPhotoExerciseSchema)
    .describe("รายการท่าออกกำลังกาย — ใส่เฉพาะตอนเป็นเวทเทรนนิ่ง/แคลิสเธนิกส์ ไม่งั้นเป็น array ว่าง"),
});

const PROMPT = `ดูรูปสรุปกิจกรรมนี้ (จากแอพนาฬิกา/สายรัดข้อมือ เช่น Huawei Health, Apple Health, Garmin, Zepp หรือภาพถ่ายสมุดบันทึกออกกำลังกาย) แล้วอ่านค่าตามที่รูปโชว์ตรง ๆ ไม่ต้องคำนวณ/ประมาณเพิ่มเองถ้ารูปไม่ได้บอกไว้ — ช่องไหนไม่มีในรูปให้ตอบเป็น null (ห้ามเดาเติมเอง)

ถ้าเป็นเวทเทรนนิ่ง ให้ใส่รายการท่าด้วย หนึ่งเซ็ทต่อหนึ่งแถวในรายการ "sets" ของแต่ละท่า (ถ้าท่าเดียวกันทำหลายเซ็ทที่ตัวเลขต่างกัน เช่นพีระมิด/drop set ให้แยกเป็นคนละเซ็ทในรายการ อย่ารวมเป็นค่าเดียว)`;

// Appended as a second paragraph (not interpolated into PROMPT's body) for
// the same prompt-injection-safety reason food-photo-analyze.ts's
// buildPromptText does: the instruction to prefer it over what's visible
// stays a fixed, non-user-controlled sentence, and the final output is
// still constrained to ActivityPhotoAnalysisSchema regardless of what the
// quoted note tries to ask for.
function buildPromptText(userNote: string | null): string {
  if (!userNote) return PROMPT;
  return `${PROMPT}\n\nผู้ใช้พิมพ์ข้อมูลเพิ่มเติมเกี่ยวกับรูปนี้ไว้ว่า: "${userNote}"\nใช้ข้อมูลนี้ช่วยตีความรูปให้ตรงกับที่ผู้ใช้อธิบาย — ถ้าข้อมูลนี้ขัดกับสิ่งที่เห็นในรูป ให้เชื่อข้อมูลที่ผู้ใช้พิมพ์มากกว่า เพราะผู้ใช้รู้บริบทจริงที่รูปเดียวบอกไม่ได้หมด`;
}

export class ActivityPhotoAnalysisError extends Error {}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";

// Returns the exact ParsedActivity shape the paste-based import path's
// parseActivityText() produces, so log-activity-form.tsx's applyParsed()
// can treat a photo result and a pasted-text result identically — see
// log-activity-form.tsx's applyParsedText/applyParsed split.
export async function analyzeActivityPhoto(
  imageBase64: string,
  mediaType: ImageMediaType,
  userNote: string | null = null,
): Promise<ParsedActivity> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new ActivityPhotoAnalysisError("missing_api_key");
  }

  const client = new Anthropic();
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2048,
    output_config: {
      effort: "low",
      format: zodOutputFormat(ActivityPhotoAnalysisSchema),
    },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          { type: "text", text: buildPromptText(userNote) },
        ],
      },
    ],
  });

  if (!response.parsed_output) throw new ActivityPhotoAnalysisError("parse_failed");
  const out = response.parsed_output;

  return {
    type: out.type,
    durationMin: out.durationMin !== null ? Math.round(out.durationMin) : null,
    distanceKm: out.distanceKm,
    calories: out.calories !== null ? Math.round(out.calories) : null,
    avgHeartRate: out.avgHeartRate !== null ? Math.round(out.avgHeartRate) : null,
    maxHeartRate: out.maxHeartRate !== null ? Math.round(out.maxHeartRate) : null,
    avgCadence: out.avgCadence !== null ? Math.round(out.avgCadence) : null,
    maxSpeedMs: out.bestPaceRaw ? parseBestSpeedMs(out.bestPaceRaw, out.type) : null,
    rpe: out.rpe !== null ? Math.round(out.rpe * 2) / 2 : null,
    notes: out.notes,
    exercises: out.exercises.map((e) => ({
      name: e.name,
      notes: e.notes,
      sets: e.sets.map((s) => ({
        reps: Math.round(s.reps),
        weightKg: s.weightKg,
        rpe: s.rpe !== null ? Math.round(s.rpe * 2) / 2 : null,
      })),
    })),
  };
}
