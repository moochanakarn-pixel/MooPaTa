import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { ParsedFoodRow } from "./meal-import-parse";

// Vision analysis of a food photo — calls Claude directly from the server,
// unlike the paste-based "นำเข้าจาก AI" flow (`meal-import-parse.ts`/
// `import-meal-panel.tsx`) which asks the user to copy a prompt to their
// own AI chat account and paste the answer back. There's no text for the
// user to copy from a photo, so the server has to hold the API key and do
// the vision call itself — this is the one AI-import path in the app that
// costs the app owner real money per use (a few satang per photo on
// Haiku), not the user's own AI account.
const MODEL = "claude-haiku-5-5"; // simple photo classification/estimation — doesn't need a bigger model

const FoodPhotoItemSchema = z.object({
  name: z.string().describe("ชื่ออาหารหรือเครื่องดื่มที่เห็นในรูป เป็นภาษาไทย"),
  // Filled in BEFORE the numeric fields below (Zod schema field order == the
  // order Claude fills them in for structured output), so the model has to
  // reason through ingredients/cooking method/size-vs-reference-object once
  // per item before it commits to a gram figure, instead of jumping straight
  // to a number. This field is never surfaced to the user or stored anywhere
  // (dropped in analyzeFoodPhoto's .map() below) — it only exists to make the
  // numbers that follow it more accurate, the same "think before you answer"
  // trick a chain-of-thought prompt uses, just expressed as schema order
  // instead of prose instructions (which structured output can't rely on
  // the model to actually follow in sequence otherwise).
  visualEstimate: z
    .string()
    .describe(
      "อธิบายสั้น ๆ ก่อนตัดสินใจตัวเลข: ส่วนประกอบหลักที่เห็นในจาน/แก้ว, วิธีปรุง (ทอด/ผัด/ต้ม/นึ่ง/ย่าง/ดิบ ฯลฯ — มีผลต่อความหนาแน่นแคลอรี่มาก โดยเฉพาะน้ำมัน/ซอสที่เห็น), และเทียบขนาดกับวัตถุอ้างอิงที่เห็นในรูป (เช่น เส้นผ่านศูนย์กลางจานกินข้าวทั่วไป ~24-26ซม., ชามก๋วยเตี๋ยว ~500-600มล., ช้อนโต๊ะ ~15มล., ไข่ไก่ 1 ฟอง ~50ก., กำปั้น ~1 ถ้วยตวง, ฝ่ามือ (ไม่รวมนิ้ว) ≈ 1 ที่สำหรับเนื้อสัตว์) ถ้าไม่มีวัตถุอ้างอิงให้เทียบกับขนาดจานตามมาตรฐาน",
    ),
  estimatedGrams: z
    .number()
    .describe("น้ำหนักโดยประมาณของรายการนี้ หน่วยกรัม — ต้องสอดคล้องกับเหตุผลที่ให้ไว้ใน visualEstimate"),
  calories: z.number().describe("แคลอรี่รวมของปริมาณที่ประมาณไว้ หน่วย kcal"),
  proteinG: z.number().describe("โปรตีนรวม หน่วยกรัม"),
  carbG: z.number().describe("คาร์โบไฮเดรตรวม หน่วยกรัม"),
  fatG: z.number().describe("ไขมันรวม หน่วยกรัม"),
});

const FoodPhotoAnalysisSchema = z.object({
  // Only meaningful when there's more than one item below AND they're all
  // part of one serving someone would call "a dish" (e.g. the soup/
  // noodles/pork of one bowl of ramen) — null for a single item, or for
  // several unrelated items in the same photo (e.g. a plate of fried rice
  // next to a glass of orange juice), since there's nothing to usefully
  // group those under. Used only to label a collapsible group in the
  // diary UI (PhotoMealPanel/groupLogEntriesByLabel) — never affects how
  // any item's own macros are computed.
  dishName: z
    .string()
    .nullable()
    .describe(
      "ชื่อเรียกรวมของอาหารทั้งจาน ถ้ารายการด้านล่างเป็นส่วนประกอบของอาหารจานเดียวกัน (เช่น 'ทงคตสึราเมง' สำหรับรูปที่มีทั้งซุป เส้น หมู) ใส่ null ถ้ามีรายการเดียว หรือถ้ารายการที่เห็นเป็นอาหาร/เครื่องดื่มคนละอย่างที่ไม่ได้นับเป็นจานเดียวกัน (เช่น ข้าวผัดคู่กับน้ำส้ม)",
    ),
  items: z.array(FoodPhotoItemSchema),
});

// Same safety-margin direction as AI_PROMPT_TEMPLATE in import-meal-panel.tsx
// (underestimating calories eaten hurts weight control more than
// overestimating slightly) — kept in sync by hand since this prompt is never
// copy-pasted by a user, so there's no shared template to drift apart from
// the way the two AI-import prompts elsewhere in the app risk doing.
//
// The portion-estimation guidance below (reference objects, ingredient
// breakdown, cooking-method effect on calorie density) was added after a
// user asked for more accurate estimates — the single biggest source of
// error in a photo-based estimate isn't the per-100g macro math (the model
// already knows that well) but the *gram* guess itself, so that's the part
// this prompt spends the most words steering.
const PROMPT = `ดูรูปนี้แล้วระบุว่ามีอาหารหรือเครื่องดื่มอะไรบ้าง (แยกเป็นรายการถ้ามีมากกว่า 1 อย่างในรูป เช่น ข้าวกับกับข้าวหลายอย่างในจานเดียว) ประมาณน้ำหนัก (กรัม) ของแต่ละรายการ แล้วคำนวณแคลอรี่ โปรตีน คาร์บ และไขมันของปริมาณที่ประมาณนั้น

วิธีประมาณน้ำหนักให้แม่นขึ้น (ทำตามลำดับนี้ในฟิลด์ visualEstimate ก่อนตอบตัวเลข):
1. แยกส่วนประกอบของแต่ละรายการให้ละเอียด (เช่น "ข้าวผัด" มีทั้งข้าว เนื้อสัตว์ ไข่ ผัก น้ำมัน — อย่าประมาณเป็นก้อนเดียวหยาบ ๆ) แล้วกะน้ำหนักแยกส่วนก่อนรวมเป็นยอดของทั้งรายการ ถ้าเห็นน้ำมัน/ซอส/ครีมเคลือบชัดเจน ให้นับน้ำหนัก/แคลอรี่ของส่วนนั้นเพิ่มด้วย ไม่ใช่แค่ตัวอาหารหลัก
2. สังเกตวิธีปรุง (ทอด/ผัดน้ำมันเยอะ/ต้ม/นึ่ง/ย่าง/ดิบ) เพราะมีผลต่อความหนาแน่นแคลอรี่มาก — ของทอด/ผัดน้ำมันมากมักมีแคลอรี่ต่อกรัมสูงกว่าของต้ม/นึ่งแบบเดียวกันชัดเจน
3. เทียบขนาดกับวัตถุอ้างอิงที่เห็นในรูปเสมอถ้ามี (จาน/ชาม/ช้อน/มือ/ขวดน้ำ ฯลฯ) แทนการกะเอาจากสายตาล้วน ๆ — ใช้มาตรฐานทั่วไปถ้าไม่มีวัตถุอ้างอิงอื่น: จานกินข้าวทั่วไปเส้นผ่านศูนย์กลาง ~24-26ซม., ชามก๋วยเตี๋ยว/ซุป ~500-600มล., ช้อนโต๊ะ ~15มล., ไข่ไก่ 1 ฟอง ~50ก., 1 กำปั้น ≈ 1 ถ้วยตวง (~240มล.), ฝ่ามือไม่รวมนิ้ว ≈ เนื้อสัตว์ 1 ที่ (~85-115ก.)
4. ถ้ามุมกล้อง/แสง/สิ่งบดบังทำให้เห็นปริมาณจริงไม่ชัด (เช่น เห็นแค่ด้านบนของชาม มองไม่เห็นก้นชาม) ให้บอกไว้ใน visualEstimate ด้วยว่าทำไมถึงไม่แน่ใจ แล้วใช้หลัก safety margin ในข้อถัดไป

ถ้ารายการที่แยกไว้เป็นส่วนประกอบของอาหารจานเดียวกัน (เช่น ซุป เส้น และหมู ที่เป็นส่วนประกอบของราเมงชามเดียว) ให้ตั้งชื่อรวมของจานนั้นไว้ที่ dishName ด้วย (เช่น "ทงคตสึราเมง") — ใส่ null ถ้ามีรายการเดียว หรือถ้าในรูปมีอาหาร/เครื่องดื่มหลายอย่างที่ไม่ได้นับเป็นจานเดียวกัน

ถ้าไม่แน่ใจปริมาณที่แท้จริง ให้ใช้หลัก safety margin คือประมาณแบบเผื่อไว้ก่อน เลือกใช้ค่าแคลอรี่/แมโครที่ค่อนไปทางสูงในช่วงที่เป็นไปได้ ดีกว่าค่าต่ำสุด เพราะประเมินแคลอรี่ที่กินต่ำกว่าความจริงจะกระทบการควบคุมน้ำหนักมากกว่าประเมินสูงกว่าจริงเล็กน้อย

ถ้าในรูปไม่เห็นอาหารหรือเครื่องดื่มเลย ให้ตอบ dishName เป็น null และ items เป็น array ว่าง`;

export class FoodPhotoAnalysisError extends Error {}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";

// Optional free-text context the user types in before analyzing (e.g. "กิน
// ไปแค่ 2 แผ่นจากทั้งห่อ 10 แผ่น") — a photo alone can't show how much of a
// multi-serving item was actually eaten, so this lets the user correct what
// the photo would otherwise make the model guess at. Appended as a second
// paragraph rather than interpolated into PROMPT's body so the instruction
// to prefer it over what's visible stays a fixed, non-user-controlled
// sentence — the quoted note itself is the only user-controlled part of the
// final prompt text.
function buildPromptText(userNote: string | null): string {
  if (!userNote) return PROMPT;
  return `${PROMPT}\n\nผู้ใช้พิมพ์ข้อมูลเพิ่มเติมเกี่ยวกับรูปนี้ไว้ว่า: "${userNote}"\nใช้ข้อมูลนี้ปรับปริมาณ/การตีความรูปให้ตรงกับที่ผู้ใช้อธิบาย (เช่น กินไปแค่บางส่วนจากที่เห็นในรูปทั้งหมด ปริมาณจริงต่างจากที่ดูด้วยตาเปล่า) แทนที่จะประมาณจากภาพอย่างเดียว — ถ้าข้อมูลนี้ขัดกับสิ่งที่เห็นในรูป ให้เชื่อข้อมูลที่ผู้ใช้พิมพ์มากกว่า เพราะผู้ใช้รู้บริบทจริงที่รูปเดียวบอกไม่ได้หมด`;
}

export interface FoodPhotoAnalysisResult {
  // See FoodPhotoAnalysisSchema's dishName field — null whenever there's
  // nothing meaningful to group the items under (0 or 1 item, or several
  // unrelated items). Never required to be non-null even with >1 item: the
  // model can still legitimately say two items aren't one dish.
  dishName: string | null;
  items: ParsedFoodRow[];
}

// items is in the exact ParsedFoodRow shape the paste-based import flow
// uses, so the UI's editable-rows-and-save code can treat a photo result and
// a pasted-text result identically. hasRealGrams is always true here — a
// vision estimate always gives *some* weight, unlike a pasted table that may
// have no weight column at all for a serving like "1 scoop of whey".
export async function analyzeFoodPhoto(
  imageBase64: string,
  mediaType: ImageMediaType,
  userNote: string | null = null,
): Promise<FoodPhotoAnalysisResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new FoodPhotoAnalysisError("missing_api_key");
  }

  const client = new Anthropic();
  const response = await client.messages.parse({
    model: MODEL,
    // Was 2048, then 4096 — still too tight. Claude Haiku 5.5 runs adaptive
    // thinking by default, and `effort` (raised to "medium" below) directly
    // controls how much it thinks — those thinking tokens count against
    // max_tokens the same as the visible output does. Stacking a higher
    // effort *and* the new visualEstimate reasoning field (longer per-item
    // output) on top of the old 2048/4096 budget risks truncating mid-item
    // on a busy multi-item photo, which fails the whole request outright
    // (`client.messages.parse()` can't produce `parsed_output` from a
    // half-written JSON object, so `analyzeFoodPhoto` throws `parse_failed`
    // instead of just returning a slightly-off estimate — a correctness
    // regression, not just a quality one). Raising the cap costs nothing
    // extra unless it's actually used — this is a ceiling, not a spend —
    // so there's no reason to keep it tight; 16000 matches this app's own
    // documented default for a non-streaming request with no hard reason
    // to go lower.
    max_tokens: 16000,
    output_config: {
      // Was "low" (an explicit cost-saving step below this model's own
      // documented default of "medium"). A user asked for more accurate
      // estimates, so this trades a small per-photo cost increase (still a
      // Haiku-tier call) for the model's default reasoning depth instead of
      // a deliberately reduced one — combined with the portion-estimation
      // guidance in PROMPT and the visualEstimate reasoning field, this is
      // the accuracy lever that's actually worth spending on here; swapping
      // to a bigger model would cost much more per photo for a smaller
      // marginal gain on what is fundamentally a portion-size guessing task.
      effort: "medium",
      format: zodOutputFormat(FoodPhotoAnalysisSchema),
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

  if (!response.parsed_output) throw new FoodPhotoAnalysisError("parse_failed");

  const items = response.parsed_output.items.map((item) => ({
    name: item.name,
    grams: Math.max(1, Math.round(item.estimatedGrams)),
    calories: Math.max(0, item.calories),
    proteinG: Math.max(0, item.proteinG),
    carbG: Math.max(0, item.carbG),
    fatG: Math.max(0, item.fatG),
    hasRealGrams: true,
  }));
  // Dropped to null when there's nothing to group — mirrors the schema's own
  // "only meaningful with >1 item" rule rather than trusting the model to
  // always honor it, since a stray dishName on a single-item result would
  // otherwise just sit unused (groupLabel is never set from it either way —
  // see PhotoMealPanel — but keeping this shape honest avoids confusion for
  // any future caller of this function).
  const dishName = items.length > 1 ? response.parsed_output.dishName : null;

  return { dishName, items };
}
