"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { GENERIC_UNIT, GRAM_UNIT, MEAL_TYPE_LABEL } from "@/lib/food";
import { parseMealText, type ParsedFoodRow } from "@/lib/meal-import-parse";

const MEAL_TYPE_OPTIONS = ["", "BREAKFAST", "LUNCH", "DINNER", "SNACK"].map((value) => ({
  value,
  label: MEAL_TYPE_LABEL[value],
}));

const INPUT_CLASS =
  "w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:ring-1 focus:ring-neutral-600";

const PLACEHOLDER = `ชื่อเมนู | ปริมาณ | แคลอรี่ | โปรตีน | คาร์บ | ไขมัน
ข้าวสวย | 235 ก. | 300 kcal | 4.5 ก. | 65 ก. | 0.7 ก.
กระเพราเนื้อสับ | 135 ก. | 230 kcal | 20 ก. | 6.5 ก. | 15 ก.

ดื่มน้ำ 550 มล.`;

// A ready-made prompt the user can copy straight into Claude/ChatGPT — the
// real first hurdle for someone new to this feature isn't reading the
// parsed result, it's not knowing how to ask an AI for one in a format
// this parser can actually read. Asking for a markdown table with an
// explicit header row (rather than the old bare "name grams kcal protein
// carb fat" line) matters beyond readability: the app reads column
// positions off the header's own labels (detectColumnIndices) instead of
// guessing them from position — the exact guesswork that misread a
// grams-less line's kcal as its grams column and shifted every macro over
// by one (see the "|" separators below, immune to that since each cell
// says what it is regardless of order or an AI occasionally skipping a
// column). The worked example at the end is a few-shot cue for AI apps
// with weaker instruction-following than Claude/GPT-tier models — a bare
// instruction leaves more room for those to drift on column count/order,
// while a concrete filled-in table leaves nothing to guess. Uses the same
// "| ... |" pipe styling as the header instruction above throughout, so
// there's no mixed signal about whether the edge pipes matter (they
// don't, to our parser, but keeping it consistent is one less thing for
// the AI to have to reconcile).
// The safety-margin line exists because underestimating calories eaten is
// the direction that actually hurts someone's weight-control goal (silently
// eating more than logged) — overestimating slightly just means their diary
// looks a bit worse than reality, a harmless direction to err in. Telling
// the AI to round toward the higher end of its uncertainty range when it
// isn't sure biases every downstream estimate that way, for free, with no
// change needed to the parser itself (it just reads whatever number comes
// back).
const AI_PROMPT_TEMPLATE = `ช่วยคำนวณแคลอรี่ โปรตีน คาร์บ และไขมัน ของมื้ออาหารนี้ให้หน่อย: [อธิบายอาหารที่กินตรงนี้ เช่น ข้าวกะเพราหมูสับ 1 จาน กับไข่ดาว 1 ฟอง]

ถ้าไม่แน่ใจปริมาณที่แท้จริง ให้ใช้หลัก safety margin คือประมาณแบบเผื่อไว้ก่อน เลือกใช้ค่าแคลอรี่/แมโครที่ค่อนไปทางสูงในช่วงที่เป็นไปได้ ดีกว่าค่าต่ำสุด เพราะประเมินแคลอรี่ที่กินต่ำกว่าความจริงจะกระทบการควบคุมน้ำหนักมากกว่าประเมินสูงกว่าจริงเล็กน้อย

ตอบกลับมาเป็นตาราง markdown เท่านั้น ไม่ต้องมีคำอธิบายอื่นแทรก โดยมีแถวหัวตารางขึ้นต้นตามนี้เป๊ะๆ แล้วตามด้วยเมนูละหนึ่งแถว:
| ชื่อเมนู | ปริมาณ | แคลอรี่ | โปรตีน | คาร์บ | ไขมัน |

ตัวอย่าง:
| ชื่อเมนู | ปริมาณ | แคลอรี่ | โปรตีน | คาร์บ | ไขมัน |
| บะหมี่ต้มยำหมูน้ำใส | 450 ก. | 405 kcal | 22 ก. | 47.5 ก. | 13.5 ก. |
| ข้าวสวย | 180 ก. | 207 kcal | 3.3 ก. | 45 ก. | 0 ก. |
| หมูผัดผักบุ้ง | 200 ก. | 225 kcal | 13.2 ก. | 11.5 ก. | 13.5 ก. |`;

// A row the user is reviewing before it gets saved — same shape as a
// parsed row, but with fields as editable strings and a keep/remove flag,
// since the parser is a heuristic over free-form pasted text and will
// occasionally misread a line.
interface EditableRow extends Omit<ParsedFoodRow, "grams" | "calories" | "proteinG" | "carbG" | "fatG"> {
  id: number;
  grams: string;
  calories: string;
  proteinG: string;
  carbG: string;
  fatG: string;
  keep: boolean;
}

function toEditable(rows: ParsedFoodRow[]): EditableRow[] {
  return rows.map((r, i) => ({
    id: i,
    name: r.name,
    grams: String(r.grams),
    calories: String(Math.round(r.calories)),
    proteinG: String(Math.round(r.proteinG)),
    carbG: String(Math.round(r.carbG)),
    fatG: String(Math.round(r.fatG)),
    hasRealGrams: r.hasRealGrams,
    keep: true,
  }));
}

// Lets the user paste a nutrition breakdown they got from an AI chat
// (Claude, ChatGPT, etc. — the "how many calories is this meal" table
// people already do manually before typing everything into the search box
// one dish at a time) and log the whole meal in one go. The parse is shown
// back as an editable, individually-removable preview rather than saved
// straight away — free-form text parsing will sometimes get a row wrong,
// and this is the safety net for that.
export function ImportMealPanel({
  onClose,
  viewDate,
  isToday,
}: {
  onClose: () => void;
  viewDate: string;
  isToday: boolean;
}) {
  const router = useRouter();
  // See nutrition-profile-form.tsx's identical comment: this sits behind a
  // parsed-result deep state the earlier label/select-name a11y sweep never
  // exercised, so the mealType/waterMl <label>s below were never actually
  // tied to their fields via htmlFor/id — found during a follow-up audit.
  const mealTypeInputId = useId();
  const waterMlInputId = useId();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<EditableRow[] | null>(null);
  const [waterMl, setWaterMl] = useState("");
  const [mealType, setMealType] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(AI_PROMPT_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("คัดลอกไม่สำเร็จ ลองกดค้างที่ข้อความด้านล่างเพื่อคัดลอกเองแทน");
    }
  }

  function parse() {
    const result = parseMealText(text);
    setRows(toEditable(result.items));
    setWaterMl(result.waterMl !== null ? String(result.waterMl) : "");
    setError(
      result.items.length === 0
        ? "อ่านตารางไม่ออก ลองวางใหม่ หรือดูว่ารูปแบบตรงกับตัวอย่างมั้ย"
        : null
    );
  }

  function updateRow(id: number, patch: Partial<EditableRow>) {
    setRows((prev) => (prev ? prev.map((r) => (r.id === id ? { ...r, ...patch } : r)) : prev));
  }

  async function saveAll() {
    if (!rows) return;
    const kept = rows.filter((r) => r.keep);
    const water = Number(waterMl);
    if (kept.length === 0 && !(Number.isFinite(water) && water > 0)) {
      setError("ไม่มีรายการให้บันทึก");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      for (const r of kept) {
        const grams = Number(r.grams);
        const calories = Number(r.calories);
        const proteinG = Number(r.proteinG);
        const carbG = Number(r.carbG);
        const fatG = Number(r.fatG);
        if (!r.name.trim() || !Number.isFinite(grams) || grams <= 0) {
          throw new Error(`invalid_row:${r.name || "(ไม่มีชื่อ)"}`);
        }
        const ratio = 100 / grams;
        // A row with no real weight column (r.hasRealGrams false — a
        // supplement serving like "1 scoop of whey" is almost always given
        // this way) stores its totals under grams=1 as an arbitrary
        // denominator, not an actual gram. Without marking it unit-based
        // here too, it'd carry the exact same 100x-inflated-looking per100g
        // values as a manually-typed "1 ก." custom food (see food-log-view's
        // gram/unit toggle) — editable, but showing something like "12000
        // kcal ต่อ 100 ก." makes fixing it later needlessly confusing.
        const res = await fetch("/api/food/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            grams,
            mealType: mealType || null,
            ...(isToday ? {} : { loggedAt: viewDate }),
            food: {
              name: r.name.trim(),
              caloriesPer100g: (Number.isFinite(calories) ? calories : 0) * ratio,
              proteinPer100g: (Number.isFinite(proteinG) ? proteinG : 0) * ratio,
              carbPer100g: (Number.isFinite(carbG) ? carbG : 0) * ratio,
              fatPer100g: (Number.isFinite(fatG) ? fatG : 0) * ratio,
              source: "CUSTOM",
              unitLabel: r.hasRealGrams ? GRAM_UNIT : GENERIC_UNIT,
            },
          }),
        });
        if (!res.ok) throw new Error("save_failed");
      }
      if (Number.isFinite(water) && water > 0) {
        const res = await fetch("/api/water/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ml: Math.round(water), ...(isToday ? {} : { loggedAt: viewDate }) }),
        });
        if (!res.ok) throw new Error("save_failed");
      }
      router.refresh();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg.startsWith("invalid_row:") ? `ข้อมูลของ "${msg.split(":")[1]}" ไม่ครบ แก้ก่อนบันทึก` : "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium text-neutral-300">นำเข้าจาก AI</h3>
        <button onClick={onClose} className="text-xs text-neutral-500 hover:text-neutral-300">
          ปิด
        </button>
      </div>

      {!rows ? (
        <>
          <div className="mb-3 rounded-lg border border-neutral-800 bg-neutral-900/60 p-3">
            <p className="text-xs text-neutral-400">
              1. คัดลอกคำสั่งนี้ไปวางถาม AI (Claude, ChatGPT) แล้วเติมว่ามื้อนี้กินอะไรไปบ้าง
            </p>
            <button
              type="button"
              onClick={copyPrompt}
              className="mt-2 rounded-lg border border-neutral-700 px-3 py-1.5 text-xs font-medium text-neutral-300 transition hover:border-neutral-600 hover:bg-neutral-800"
            >
              {copied ? "คัดลอกแล้ว ✓" : "คัดลอกคำสั่งสำหรับถาม AI"}
            </button>
            <p className="mt-2 text-xs text-neutral-400">2. คัดลอกคำตอบที่ได้มาวางในช่องด้านล่างนี้</p>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={PLACEHOLDER}
            rows={8}
            className={`${INPUT_CLASS} resize-y font-mono text-xs`}
          />
          <p className="mt-2 text-xs text-neutral-600">
            ต้องมีชื่อเมนู ปริมาณ แคลอรี่ โปรตีน คาร์บ และไขมัน ต่อบรรทัด — ถ้า AI ตอบเป็นตารางมี header แบบตัวอย่างข้างบน
            ระบบจะอ่านค่าถูกต้องแม่นยำที่สุด แต่ถ้าตอบมาเป็นข้อความรูปแบบอื่นก็ยังวางได้เหมือนเดิม
          </p>
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          <button
            onClick={parse}
            disabled={!text.trim()}
            className="mt-3 rounded-lg bg-[#fc4c02] px-4 py-2 text-sm font-medium text-strava-ink transition hover:bg-[#e04402] disabled:opacity-50"
          >
            แปลงข้อมูล
          </button>
        </>
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="py-4 text-center text-sm text-neutral-500">ไม่พบรายการอาหารในข้อความนี้</p>
          ) : (
            <div className="space-y-2">
              {rows.map((r) => (
                <div key={r.id} className={`rounded-lg border border-neutral-800 p-3 ${!r.keep ? "opacity-40" : ""}`}>
                  <div className="mb-2 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={r.keep}
                      onChange={(e) => updateRow(r.id, { keep: e.target.checked })}
                      aria-label={`เก็บรายการที่ ${r.id + 1} ไว้`}
                      className="h-4 w-4"
                    />
                    <input
                      value={r.name}
                      onChange={(e) => updateRow(r.id, { name: e.target.value })}
                      disabled={!r.keep}
                      aria-label={`ชื่ออาหาร รายการที่ ${r.id + 1}`}
                      className={`${INPUT_CLASS} flex-1 disabled:opacity-50`}
                    />
                  </div>
                  <p className="mb-1.5 pl-6 text-[11px] text-neutral-600">ประมาณจากช่วงที่ AI ให้มา</p>
                  <div className="grid grid-cols-5 gap-1.5 pl-6">
                    {(
                      [
                        ["grams", r.hasRealGrams ? "กรัม" : "หน่วย*"],
                        ["calories", "kcal"],
                        ["proteinG", "โปรตีน"],
                        ["carbG", "คาร์บ"],
                        ["fatG", "ไขมัน"],
                      ] as const
                    ).map(([field, label]) => (
                      <div key={field}>
                        <input
                          type="number"
                          min="0"
                          value={r[field]}
                          onChange={(e) => updateRow(r.id, { [field]: e.target.value })}
                          disabled={!r.keep}
                          aria-label={`${label} รายการที่ ${r.id + 1}`}
                          className={`${INPUT_CLASS} disabled:opacity-50`}
                        />
                        <p className="mt-0.5 text-center text-[10px] text-neutral-600">{label}</p>
                      </div>
                    ))}
                  </div>
                  {!r.hasRealGrams && (
                    <p className="mt-1 pl-6 text-[10px] text-neutral-600">
                      *ไม่มีคอลัมน์น้ำหนักในตารางที่วางมา ตัวเลข kcal/โปรตีน/คาร์บ/ไขมันด้านบนคือยอดรวมของรายการนี้ทั้งหมดอยู่แล้ว
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex items-center gap-3 border-t border-neutral-800 pt-3">
            <div className="flex items-center gap-2">
              <label htmlFor={mealTypeInputId} className="text-xs text-neutral-500">มื้อ</label>
              <select
                id={mealTypeInputId}
                value={mealType}
                onChange={(e) => setMealType(e.target.value)}
                className={`${INPUT_CLASS} w-32`}
              >
                {MEAL_TYPE_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor={waterMlInputId} className="text-xs text-neutral-500">น้ำ (มล.)</label>
              <input
                id={waterMlInputId}
                type="number"
                min="0"
                value={waterMl}
                onChange={(e) => setWaterMl(e.target.value)}
                placeholder="ไม่มี"
                className={`${INPUT_CLASS} w-24`}
              />
            </div>
          </div>

          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}

          <div className="mt-3 flex gap-2">
            <button
              onClick={saveAll}
              disabled={saving}
              className="rounded-lg bg-[#fc4c02] px-4 py-2 text-sm font-medium text-strava-ink transition hover:bg-[#e04402] disabled:opacity-50"
            >
              {saving ? "กำลังบันทึก..." : "บันทึกทั้งหมด"}
            </button>
            <button
              onClick={() => setRows(null)}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-300 hover:border-neutral-600"
            >
              วางข้อความใหม่
            </button>
          </div>
        </>
      )}
    </div>
  );
}
