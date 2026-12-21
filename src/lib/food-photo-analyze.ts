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
  estimatedGrams: z.number().describe("น้ำหนักโดยประมาณของรายการนี้ หน่วยกรัม"),
  calories: z.number().describe("แคลอรี่รวมของปริมาณที่ประมาณไว้ หน่วย kcal"),
  proteinG: z.number().describe("โปรตีนรวม หน่วยกรัม"),
  carbG: z.number().describe("คาร์โบไฮเดรตรวม หน่วยกรัม"),
  fatG: z.number().describe("ไขมันรวม หน่วยกรัม"),
});

const FoodPhotoAnalysisSchema = z.object({
  items: z.array(FoodPhotoItemSchema),
});

// Same safety-margin direction as AI_PROMPT_TEMPLATE in import-meal-panel.tsx
// (underestimating calories eaten hurts weight control more than
// overestimating slightly) — kept in sync by hand since this prompt is never
// copy-pasted by a user, so there's no shared template to drift apart from
// the way the two AI-import prompts elsewhere in the app risk doing.
const PROMPT = `ดูรูปนี้แล้วระบุว่ามีอาหารหรือเครื่องดื่มอะไรบ้าง (แยกเป็นรายการถ้ามีมากกว่า 1 อย่างในรูป เช่น ข้าวกับกับข้าวหลายอย่างในจานเดียว) ประมาณน้ำหนัก (กรัม) ของแต่ละรายการ แล้วคำนวณแคลอรี่ โปรตีน คาร์บ และไขมันของปริมาณที่ประมาณนั้น

ถ้าไม่แน่ใจปริมาณที่แท้จริง ให้ใช้หลัก safety margin คือประมาณแบบเผื่อไว้ก่อน เลือกใช้ค่าแคลอรี่/แมโครที่ค่อนไปทางสูงในช่วงที่เป็นไปได้ ดีกว่าค่าต่ำสุด เพราะประเมินแคลอรี่ที่กินต่ำกว่าความจริงจะกระทบการควบคุมน้ำหนักมากกว่าประเมินสูงกว่าจริงเล็กน้อย

ถ้าในรูปไม่เห็นอาหารหรือเครื่องดื่มเลย ให้ตอบ items เป็น array ว่าง`;

export class FoodPhotoAnalysisError extends Error {}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";

// Returns rows in the exact ParsedFoodRow shape the paste-based import flow
// uses, so the UI's editable-rows-and-save code can treat a photo result and
// a pasted-text result identically. hasRealGrams is always true here — a
// vision estimate always gives *some* weight, unlike a pasted table that may
// have no weight column at all for a serving like "1 scoop of whey".
export async function analyzeFoodPhoto(imageBase64: string, mediaType: ImageMediaType): Promise<ParsedFoodRow[]> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new FoodPhotoAnalysisError("missing_api_key");
  }

  const client = new Anthropic();
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2048,
    output_config: {
      effort: "low", // simple extraction task — low effort is the cost/quality sweet spot per the model's own guidance
      format: zodOutputFormat(FoodPhotoAnalysisSchema),
    },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });

  if (!response.parsed_output) throw new FoodPhotoAnalysisError("parse_failed");

  return response.parsed_output.items.map((item) => ({
    name: item.name,
    grams: Math.max(1, Math.round(item.estimatedGrams)),
    calories: Math.max(0, item.calories),
    proteinG: Math.max(0, item.proteinG),
    carbG: Math.max(0, item.carbG),
    fatG: Math.max(0, item.fatG),
    hasRealGrams: true,
  }));
}
