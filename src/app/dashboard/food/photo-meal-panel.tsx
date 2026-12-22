"use client";

import { useId, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { GRAM_UNIT, MEAL_TYPE_LABEL } from "@/lib/food";
import type { ParsedFoodRow } from "@/lib/meal-import-parse";
import { Button, Spinner } from "@/components/button";
import { SkeletonBar } from "@/components/skeleton";

// Grandchild of the diary page, opened from a secondary button in the add-
// food panel — same i18n scope decision as import-meal-panel.tsx/
// food-label-scanner.tsx (CLAUDE.md "ยังไม่แปล (ตั้งใจ)"): the trigger button
// in food-log-view.tsx is translated, this panel's own contents stay
// Thai-only. Deliberately NOT sharing code with ImportMealPanel despite the
// near-identical confirm/save block below — the two differ only in how
// `rows` gets populated (paste+parse vs. upload+AI-analyze), and keeping
// each panel a single self-contained file means this new feature can't
// regress the existing, already-shipped paste flow.
const MEAL_TYPE_OPTIONS = ["", "BREAKFAST", "LUNCH", "DINNER", "SNACK"].map((value) => ({
  value,
  label: MEAL_TYPE_LABEL[value],
}));

const INPUT_CLASS =
  "w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:ring-1 focus:ring-neutral-600";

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

function errorMessage(code: string): string {
  switch (code) {
    case "ai_not_configured":
      return "ฟีเจอร์นี้ยังไม่พร้อมใช้งาน (ยังไม่ได้ตั้งค่าในระบบ)";
    case "too_large":
      return "ไฟล์รูปใหญ่เกินไป ลองถ่ายใหม่หรือเลือกรูปที่เล็กกว่านี้";
    case "invalid_type":
    case "invalid_file":
      return "ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ";
    case "rate_limited":
      return "ระบบ AI มีคนใช้เยอะตอนนี้ ลองใหม่อีกครั้งสักครู่";
    default:
      return "วิเคราะห์รูปไม่สำเร็จ ลองใหม่อีกครั้ง";
  }
}

export function PhotoMealPanel({
  onClose,
  viewDate,
  isToday,
}: {
  onClose: () => void;
  viewDate: string;
  isToday: boolean;
}) {
  const router = useRouter();
  // See nutrition-profile-form.tsx's identical comment: ties the visible
  // <label> below to its <textarea> by id so screen readers announce it —
  // a plain sibling <label> with no htmlFor/id pair isn't programmatically
  // associated even though it's visible right above the field.
  const noteInputId = useId();
  const mealTypeInputId = useId();
  const dishNameInputId = useId();
  const [rows, setRows] = useState<EditableRow[] | null>(null);
  // The AI's guess at an overall dish name when the rows below are all
  // components of one dish (e.g. "ทงคตสึราเมง" for soup/noodles/pork) — null
  // whenever there's nothing to group (0/1 row, or several unrelated
  // items). Editable before saving so the user can rename it or clear it to
  // opt out of grouping; only ever sent to the server (as every kept row's
  // groupLabel) when there's still more than 1 row left to group — see
  // saveAll() below and FoodLog.groupLabel's schema comment.
  const [dishName, setDishName] = useState<string | null>(null);
  const [mealType, setMealType] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Photo sits here (not sent yet) between selection and pressing "วิเคราะห์"
  // so the user can type a note first — e.g. "กินไปแค่ 2 แผ่นจากทั้งห่อ 10
  // แผ่น" — that the AI call below includes alongside the image. Without
  // this pending step the old code fired the AI call the instant a file was
  // picked, with no way to tell it anything the photo itself can't show.
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");

  function clearPending() {
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPendingFile(null);
    setNote("");
    // Also clears a stale failure message from the attempt being
    // abandoned — found via the activity-photo-import feature's own
    // testing (same pending-preview pattern copied from here): clicking
    // "ยกเลิก" after a failed analyze returned to the two-button picker
    // with the old error text still showing, with nothing left pending to
    // explain it. The failure path itself never calls clearPending() (it
    // keeps pendingFile/note so the user can just retry), so this never
    // hides an error the user hasn't dismissed yet.
    setError(null);
  }

  // Revoke any pending blob: preview before unmounting — closing via the
  // header "ปิด" button (instead of "ยกเลิก"/a successful analyze, both of
  // which already call clearPending()) used to skip this and leak the URL
  // for the rest of the page's lifetime.
  function handleClose() {
    clearPending();
    onClose();
  }

  async function handlePhoto(file: File, noteText: string) {
    setError(null);
    setAnalyzing(true);
    try {
      const form = new FormData();
      form.append("photo", file);
      if (noteText.trim()) form.append("note", noteText.trim());
      const res = await fetch("/api/food/analyze-photo", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Keep pendingFile/note on failure so the user can just retry
        // instead of re-picking the photo and retyping the note.
        setError(errorMessage(data.error ?? ""));
        return;
      }
      const items: ParsedFoodRow[] = data.items ?? [];
      setRows(toEditable(items));
      setDishName(typeof data.dishName === "string" ? data.dishName : null);
      clearPending();
      if (items.length === 0) {
        setError("ไม่พบอาหารในรูปนี้ ลองถ่ายใหม่ให้เห็นอาหารชัดเจนขึ้น");
      }
    } catch {
      setError("วิเคราะห์รูปไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setAnalyzing(false);
    }
  }

  function onFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setPendingPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setPendingFile(file);
      setError(null);
    }
    e.target.value = "";
  }

  function updateRow(id: number, patch: Partial<EditableRow>) {
    setRows((prev) => (prev ? prev.map((r) => (r.id === id ? { ...r, ...patch } : r)) : prev));
  }

  async function saveAll() {
    if (!rows) return;
    const kept = rows.filter((r) => r.keep);
    if (kept.length === 0) {
      setError("ไม่มีรายการให้บันทึก");
      return;
    }
    setError(null);
    setSaving(true);
    // Grouping only makes sense with >1 kept row — if the user unchecked
    // everything but one item, there's nothing left to collapse it with,
    // so groupLabel stays unsent (the server would reach the same "ignore
    // it" outcome anyway via the count>1 render rule, but not sending it
    // avoids storing a pointless label on a lone row).
    const groupLabel = kept.length > 1 ? dishName?.trim() || null : null;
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
        const res = await fetch("/api/food/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            grams,
            mealType: mealType || null,
            ...(isToday ? {} : { loggedAt: viewDate }),
            ...(groupLabel ? { groupLabel } : {}),
            food: {
              name: r.name.trim(),
              caloriesPer100g: (Number.isFinite(calories) ? calories : 0) * ratio,
              proteinPer100g: (Number.isFinite(proteinG) ? proteinG : 0) * ratio,
              carbPer100g: (Number.isFinite(carbG) ? carbG : 0) * ratio,
              fatPer100g: (Number.isFinite(fatG) ? fatG : 0) * ratio,
              source: "CUSTOM",
              unitLabel: GRAM_UNIT,
            },
          }),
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
        <h3 className="text-sm font-medium text-neutral-300">ถ่ายรูปอาหาร (AI)</h3>
        <Button variant="ghost" onClick={handleClose}>
          ปิด
        </Button>
      </div>

      {!rows ? (
        <>
          <p className="mb-3 text-xs text-neutral-400">
            ถ่ายรูปอาหารที่กำลังจะกิน ระบบจะให้ AI ช่วยดูว่าเป็นอาหารอะไร ประมาณปริมาณ และคำนวณแคลอรี่/โปรตีน/คาร์บ/ไขมันให้
            (ตัวเลขเป็นค่าประมาณ ตรวจสอบและแก้ไขได้ก่อนบันทึกเสมอ)
          </p>
          {analyzing ? (
            // Skeleton rows shaped like the real per-food cards below
            // (checkbox+name row, hint line, 5-column macro grid) instead
            // of a shapeless spinner box — settles into the actual result
            // without a layout jump once the response lands.
            <div className="space-y-2 rounded-xl border border-dashed border-neutral-700 p-3">
              <div className="flex items-center gap-2">
                <Spinner className="h-4 w-4 text-neutral-400" />
                <span className="text-xs text-neutral-400">กำลังวิเคราะห์รูป...</span>
              </div>
              {[0, 1].map((i) => (
                <div key={i} className="rounded-lg border border-neutral-800 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <SkeletonBar className="h-4 w-4" />
                    <SkeletonBar className="h-7 flex-1" />
                  </div>
                  <SkeletonBar className="mb-1.5 ml-6 h-2.5 w-40" />
                  <div className="grid grid-cols-5 gap-1.5 pl-6">
                    {Array.from({ length: 5 }).map((_, j) => (
                      <SkeletonBar key={j} className="h-7" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : pendingFile ? (
            <div className="rounded-xl border border-neutral-700 p-3">
              {pendingPreviewUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- local blob: preview, next/image can't load it
                <img src={pendingPreviewUrl} alt="รูปอาหารที่เลือกไว้" className="mb-3 max-h-48 w-full rounded-lg object-contain" />
              )}
              <label htmlFor={noteInputId} className="mb-1 block text-xs text-neutral-400">
                หมายเหตุเพิ่มเติม (ไม่บังคับ) — บอก AI ถ้ากินจริงไม่เท่ากับที่เห็นในรูปทั้งหมด
              </label>
              <textarea
                id={noteInputId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder='เช่น "ขนมปังห่อนี้มี 10 แผ่น กินไปแค่ 2 แผ่นในมื้อนี้"'
                className={`${INPUT_CLASS} resize-none`}
              />
              <div className="mt-2 flex gap-2">
                <Button onClick={() => handlePhoto(pendingFile, note)}>วิเคราะห์</Button>
                <Button variant="secondary" onClick={clearPending}>
                  ยกเลิก
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <label className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-700 py-6 text-center transition hover:border-neutral-600 hover:bg-neutral-800/30">
                <svg viewBox="0 0 20 20" fill="none" className="h-6 w-6 text-neutral-500">
                  <path
                    d="M4 8a2 2 0 0 1 2-2h1.5l1-1.5h7l1 1.5H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <circle cx="12" cy="13" r="3.2" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                <span className="text-xs text-neutral-400">ถ่ายรูป</span>
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={onFileInputChange} />
              </label>
              <label className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-700 py-6 text-center transition hover:border-neutral-600 hover:bg-neutral-800/30">
                <svg viewBox="0 0 20 20" fill="none" className="h-6 w-6 text-neutral-500">
                  <rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
                  <circle cx="7.5" cy="8.5" r="1.4" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5 14l3.3-3.3a1.5 1.5 0 0 1 2.1 0L15 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="text-xs text-neutral-400">เลือกจากคลังภาพ</span>
                <input type="file" accept="image/*" className="hidden" onChange={onFileInputChange} />
              </label>
            </div>
          )}
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        </>
      ) : (
        <>
          {rows.length > 1 && (
            <div className="mb-3">
              <label htmlFor={dishNameInputId} className="mb-1 block text-xs text-neutral-400">
                ชื่อจานรวม (ไม่บังคับ) — ใช้จัดกลุ่มรายการด้านล่างให้เห็นว่ามาจากจานเดียวกัน
              </label>
              <input
                id={dishNameInputId}
                value={dishName ?? ""}
                onChange={(e) => setDishName(e.target.value)}
                placeholder="เช่น ทงคตสึราเมง — เว้นว่างไว้ถ้าไม่อยากจัดกลุ่ม"
                className={INPUT_CLASS}
              />
            </div>
          )}
          {rows.length === 0 ? (
            <p className="py-4 text-center text-sm text-neutral-500">ไม่พบรายการอาหารในรูปนี้</p>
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
                  <p className="mb-1.5 pl-6 text-[11px] text-neutral-600">ประมาณจาก AI — ตรวจสอบก่อนบันทึก</p>
                  <div className="grid grid-cols-5 gap-1.5 pl-6">
                    {(
                      [
                        ["grams", "กรัม"],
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
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 border-t border-neutral-800 pt-3">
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

          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}

          <div className="mt-3 flex gap-2">
            <Button onClick={saveAll} disabled={rows.length === 0} loading={saving} loadingLabel="กำลังบันทึก...">
              บันทึกทั้งหมด
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setRows(null);
                setDishName(null);
                setError(null);
              }}
            >
              ถ่ายรูปใหม่
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
