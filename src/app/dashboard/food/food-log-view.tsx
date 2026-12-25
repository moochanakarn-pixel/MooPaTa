"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  GENERIC_UNIT,
  GRAM_UNIT,
  groupLogEntriesByLabel,
  isGramUnit,
  macrosForGrams,
  MEAL_TYPE_LABEL,
  per100gFromTotal,
  referenceQuantity,
  referenceQuantityLabel,
  type Per100g,
} from "@/lib/food";
import { THAI_FOOD_CATALOG, type CatalogFood } from "@/lib/thai-food-catalog";
import { DAILY_CHOLESTEROL_LIMIT_MG, matchesPurineKeyword } from "@/lib/health-flags";
import { FoodLabelScanner, type FoodLabelResult } from "./food-label-scanner";
import { ImportMealPanel } from "./import-meal-panel";
import { NutrientOverview, type CustomPage, type NutrientPage } from "./nutrient-overview";
import { PhotoMealPanel } from "./photo-meal-panel";
import { Button } from "@/components/button";
import { QuickDownloadSheet } from "../quick-download-sheet";

export interface PersonalFood extends Per100g {
  id: string;
  name: string;
  typicalGrams: number;
  unitLabel: string;
  // How many times this food has actually been logged, all-time — drives
  // the "เมนูที่กินบ่อย" quick-pick list in the add-food panel.
  logCount: number;
  // Toggled at the food library (/dashboard/food/library) — drives the
  // separate "เมนูโปรด" quick-pick list here, shown ahead of "เมนูที่กินบ่อย".
  isFavorite: boolean;
}

export interface TodayLogEntry {
  id: string;
  foodId: string;
  foodName: string;
  grams: number;
  mealType: string | null;
  calories: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  sugarG: number | null;
  sodiumMg: number | null;
  cholesterolMg: number | null;
  fiberG: number | null;
  unitLabel: string;
  // Set only when this row came from a photo-scan AI import that produced
  // more than one item for one dish (see FoodLog.groupLabel's schema
  // comment) — groupLogEntriesByLabel (src/lib/food.ts) uses it to render
  // this row collapsed under the dish name below instead of on its own.
  groupLabel: string | null;
}

export interface DailyTargets {
  targetCalories: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  // How much of proteinG/carbG above is from today's logged activity (see
  // applyActivityBonus in src/lib/nutrition.ts) — shown as a note so the
  // bump isn't invisible, just a bigger number with no explanation.
  carbBonusG: number;
  proteinBonusG: number;
}

export interface HealthFlags {
  highCholesterol: boolean;
  highUricAcid: boolean;
}

// A saved "มื้อโปรด" combo (see MealTemplate in schema.prisma) — summarized
// down to just what the one-tap log button in the add-food panel needs to
// show, rather than the full item list the library page's management UI
// uses (MealTemplateData in meal-templates-section.tsx).
export interface MealTemplateSummary {
  id: string;
  name: string;
  calories: number;
  itemsLabel: string;
}

type PendingFood =
  | { kind: "personal"; food: PersonalFood; grams: number }
  | { kind: "catalog"; food: CatalogFood; grams: number }
  | { kind: "label"; name: string; per100g: Per100g; grams: number }
  | { kind: "custom"; grams: number };

const INPUT_CLASS =
  "w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:ring-1 focus:ring-neutral-600";

const MEAL_TYPE_OPTIONS = ["", "BREAKFAST", "LUNCH", "DINNER", "SNACK"].map((value) => ({
  value,
  label: MEAL_TYPE_LABEL[value],
}));

// A reasonable starting guess so most people don't have to touch the meal
// selector at all — still just a default, freely overridable.
function guessMealType(): string {
  const h = new Date().getHours();
  if (h < 11) return "BREAKFAST";
  if (h < 15) return "LUNCH";
  if (h < 21) return "DINNER";
  return "SNACK";
}

export function FoodLogView({
  todayLogs,
  personalFoods,
  targets,
  viewDate,
  isToday,
  healthFlags,
  mealTemplates,
  autoOpenPhoto = false,
}: {
  todayLogs: TodayLogEntry[];
  personalFoods: PersonalFood[];
  targets: DailyTargets | null;
  viewDate: string;
  isToday: boolean;
  healthFlags: HealthFlags;
  mealTemplates: MealTemplateSummary[];
  // Set from the bottom-nav's [+] sheet (?quick=photo) — same deep-link
  // pattern as ProgressPhotosCard/BodyCompositionCard's autoOpenAngle/
  // autoOpen on the nutrition page. Without this, the fastest path to the
  // photo-AI feature (flagged as the most-used one) was: tap this sheet,
  // tap "เพิ่มอาหาร" (which just lands here, not a photo flow), then scroll
  // past the water card and the whole calorie ring to find the button.
  autoOpenPhoto?: boolean;
}) {
  const t = useTranslations("food.diary");
  const tc = useTranslations("common");
  const locale = useLocale();
  const gUnit = locale === "en" ? "g" : "ก.";
  const mgUnit = locale === "en" ? "mg" : "มก.";
  const router = useRouter();
  // See nutrition-profile-form.tsx's identical comment — the previous
  // label/select-name a11y audit never opened these two deep states (the
  // add-panel's "pending" quantity/meal editor needs clicking into a found
  // food first; the inline per-row editor needs clicking a logged row's
  // edit icon), so these 4 sibling <label>s were never actually wired to
  // their fields. Distinct ids per state since both can render at once
  // (adding a new item while a different logged row is mid-edit).
  const addQuantityInputId = useId();
  const addMealInputId = useId();
  const editQuantityInputId = useId();
  const editMealInputId = useId();
  const [query, setQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showPhotoImport, setShowPhotoImport] = useState(autoOpenPhoto);
  const photoImportRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoOpenPhoto) {
      setShowPhotoImport(true);
      photoImportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // Depends on autoOpenPhoto (not []) because tapping the [+] sheet's
    // shortcut while already on this page is a same-route navigation
    // (/dashboard/food -> /dashboard/food?quick=photo) that Next.js reuses
    // this component instance for instead of remounting it — the
    // useState(autoOpenPhoto) initializer above only ever sees the prop's
    // value at first mount, so without this the panel silently failed to
    // open on that (very reachable, since the FAB is global) path.
  }, [autoOpenPhoto]);
  const [pending, setPending] = useState<PendingFood | null>(null);
  const [customName, setCustomName] = useState("");
  const [customCalories, setCustomCalories] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customCarb, setCustomCarb] = useState("");
  const [customFat, setCustomFat] = useState("");
  // Separates "I'm entering a weight" from "I'm entering a piece/serving
  // count" for a from-scratch food — the root cause of the 100x-inflated
  // library entries was typing "1" meaning "1 piece" into a grams-only
  // field, which per100gFromTotal then read as "1 gram".
  const [customUnitMode, setCustomUnitMode] = useState<"grams" | "unit">("grams");
  const [customUnitLabel, setCustomUnitLabel] = useState(t("unitDefault"));
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editGrams, setEditGrams] = useState("");
  const [editMealType, setEditMealType] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [repeatingId, setRepeatingId] = useState<string | null>(null);
  const [copyingDay, setCopyingDay] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [loggingTemplateId, setLoggingTemplateId] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  // Which dish groups (keyed by groupLabel — see groupLogEntriesByLabel) are
  // expanded to show their individual rows. Collapsed by default: the whole
  // point is to show "1 dish" first, not every component up front.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  function toggleGroup(label: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }
  // Starts unset (matches what the server renders) and is filled in by the
  // effect below right after mount — computing the time-of-day guess in the
  // initializer would run it once during SSR and again on the client, and
  // if those two clocks disagree (e.g. a UTC server, a Thailand visitor)
  // the <select>'s initial value mismatches between server and client HTML.
  const [mealType, setMealType] = useState("");
  useEffect(() => {
    setMealType(guessMealType());
  }, []);

  const totals = useMemo(
    () =>
      todayLogs.reduce(
        (acc, l) => ({
          calories: acc.calories + l.calories,
          proteinG: acc.proteinG + l.proteinG,
          carbG: acc.carbG + l.carbG,
          fatG: acc.fatG + l.fatG,
          sugarG: acc.sugarG + (l.sugarG ?? 0),
          sodiumMg: acc.sodiumMg + (l.sodiumMg ?? 0),
          cholesterolMg: acc.cholesterolMg + (l.cholesterolMg ?? 0),
          fiberG: acc.fiberG + (l.fiberG ?? 0),
          hasMicronutrients: acc.hasMicronutrients || l.sugarG != null || l.sodiumMg != null || l.fiberG != null,
        }),
        { calories: 0, proteinG: 0, carbG: 0, fatG: 0, sugarG: 0, sodiumMg: 0, cholesterolMg: 0, fiberG: 0, hasMicronutrients: false }
      ),
    [todayLogs]
  );

  const nutrientPages: NutrientPage[] = useMemo(
    () => [
      { key: "calories", label: t("nutrients.calories"), eaten: totals.calories, target: targets?.targetCalories ?? null, unit: "kcal", color: "#fc4c02" },
      {
        key: "protein",
        label: t("nutrients.protein"),
        eaten: totals.proteinG,
        target: targets?.proteinG ?? null,
        unit: gUnit,
        color: "#38bdf8",
        bonusNote: targets && targets.proteinBonusG > 0 ? t("nutrients.bonusNote", { amount: targets.proteinBonusG }) : undefined,
      },
      {
        key: "carb",
        label: t("nutrients.carb"),
        eaten: totals.carbG,
        target: targets?.carbG ?? null,
        unit: gUnit,
        color: "#f59e0b",
        bonusNote: targets && targets.carbBonusG > 0 ? t("nutrients.bonusNote", { amount: targets.carbBonusG }) : undefined,
      },
      { key: "fat", label: t("nutrients.fat"), eaten: totals.fatG, target: targets?.fatG ?? null, unit: gUnit, color: "#f43f5e" },
    ],
    [totals, targets, t, gUnit]
  );

  // Micronutrients render as a static block below the calorie/macro rings
  // in NutrientOverview, rather than a separate section the user has to
  // scroll to find.
  const micronutrientPage: CustomPage | undefined = totals.hasMicronutrients
    ? {
        key: "micronutrients",
        label: t("micronutrients.title"),
        content: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col items-center gap-1 rounded-xl bg-neutral-900/60 py-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-500/10 text-amber-400">
                  <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                    <path
                      d="M12 3c2.5 3.2 6 7.5 6 11.2a6 6 0 0 1-12 0C6 10.5 9.5 6.2 12 3Z"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <p className="text-sm font-bold tabular-nums text-neutral-100">{Math.round(totals.sugarG)} {gUnit}</p>
                <p className="text-[11px] text-neutral-500">{t("micronutrients.sugar")}</p>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-xl bg-neutral-900/60 py-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sky-500/10 text-sky-400">
                  <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                    <path
                      d="M4 10h16M6 10l1.5 8.5A2 2 0 0 0 9.47 20h5.06a2 2 0 0 0 1.97-1.5L18 10M9 6.5c0-1.4 1.3-2.5 3-2.5s3 1.1 3 2.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <p className="text-sm font-bold tabular-nums text-neutral-100">{Math.round(totals.sodiumMg)} {mgUnit}</p>
                <p className="text-[11px] text-neutral-500">{t("micronutrients.sodium")}</p>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-xl bg-neutral-900/60 py-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                  <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                    <path
                      d="M12 21c-4-1-7-5-7-10 0-3 2-6 7-8 5 2 7 5 7 8 0 5-3 9-7 10Zm0-14v14"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <p className="text-sm font-bold tabular-nums text-neutral-100">{Math.round(totals.fiberG)} {gUnit}</p>
                <p className="text-[11px] text-neutral-500">{t("micronutrients.fiber")}</p>
              </div>
            </div>
            {healthFlags.highCholesterol && totals.cholesterolMg > 0 && (
              <p
                className={`mt-3 text-center text-xs ${
                  totals.cholesterolMg > DAILY_CHOLESTEROL_LIMIT_MG ? "text-red-400" : "text-neutral-500"
                }`}
              >
                {t("micronutrients.cholesterolToday", { value: Math.round(totals.cholesterolMg), limit: DAILY_CHOLESTEROL_LIMIT_MG })}
                {totals.cholesterolMg > DAILY_CHOLESTEROL_LIMIT_MG && ` ${t("micronutrients.overLimit")}`}
              </p>
            )}
          </>
        ),
      }
    : undefined;

  // Once the user has started typing custom macros, the portion they typed
  // them for must stay fixed — editing grams afterward would silently
  // rescale the per-100g values stored for reuse without changing what was
  // actually typed, corrupting the food's nutrition density permanently.
  const customMacrosStarted =
    pending?.kind === "custom" && (customCalories !== "" || customProtein !== "" || customCarb !== "" || customFat !== "");

  const personalMatches = query.trim()
    ? personalFoods.filter((f) => f.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8)
    : [];
  const catalogMatches = query.trim()
    ? THAI_FOOD_CATALOG.filter((f) => f.name.includes(query.trim())).slice(0, 8)
    : [];

  // How much room is left today, at typical serving sizes — the basis for
  // the "เมนูที่กินบ่อย" quick-pick list inside the add-food panel.
  // Memoized like totals/mealGroups above so typing in the search box or
  // editing custom-macro fields doesn't re-sort the list on every keystroke.
  //
  // Ranked by actual logging frequency — a real "what I actually eat"
  // list beats generic catalog dishes the user may never make. Falls back
  // to the catalog only for someone with no logging history yet at all.
  const remainingCalories = targets ? targets.targetCalories - totals.calories : null;
  // Shown as its own "เมนูโปรด" section ahead of "เมนูที่กินบ่อย" below — a
  // food starred at the library shows up here immediately even if it's
  // never actually been logged yet (logCount === 0), which the frequency
  // list below can never do on its own since it requires at least one log
  // to appear at all. Sorted by name (not logCount) since this is a
  // deliberately-curated list, not a ranking. Excluded from
  // frequentPersonalFoods below so a favorite that's also frequently eaten
  // doesn't show up twice in the same panel.
  const favoritePersonalFoods = useMemo(
    () => personalFoods.filter((f) => f.isFavorite).sort((a, b) => a.name.localeCompare(b.name, "th")),
    [personalFoods]
  );
  const frequentPersonalFoods = useMemo(
    () => personalFoods.filter((f) => f.logCount > 0 && !f.isFavorite).sort((a, b) => b.logCount - a.logCount),
    [personalFoods]
  );
  const usingFrequent = frequentPersonalFoods.length > 0;
  const suggestions = useMemo(() => {
    if (remainingCalories === null || remainingCalories <= 0) return [];
    if (usingFrequent) {
      // Already sorted by logCount — most-eaten first.
      return frequentPersonalFoods
        .map((f) => ({ food: f, ...macrosForGrams(f, f.typicalGrams) }))
        .filter((s) => s.calories <= remainingCalories)
        .slice(0, 6);
    }
    // No logging history yet at all — fall back to the built-in catalog,
    // ranked by protein density since that's usually the harder macro to
    // hit once there's still calorie headroom to spend.
    return THAI_FOOD_CATALOG.map((f) => ({ food: f, ...macrosForGrams(f, f.typicalGrams) }))
      .filter((s) => s.calories <= remainingCalories)
      .sort((a, b) => b.proteinG - a.proteinG)
      .slice(0, 6);
  }, [remainingCalories, usingFrequent, frequentPersonalFoods]);

  function pickPersonal(food: PersonalFood) {
    setShowAdd(true);
    setPending({ kind: "personal", food, grams: food.typicalGrams });
  }
  function pickCatalog(food: CatalogFood) {
    setShowAdd(true);
    setPending({ kind: "catalog", food, grams: food.typicalGrams });
  }
  function startCustom() {
    setCustomName(query.trim());
    setCustomCalories("");
    setCustomProtein("");
    setCustomCarb("");
    setCustomFat("");
    setCustomUnitMode("grams");
    setCustomUnitLabel(t("unitDefault"));
    setPending({ kind: "custom", grams: 100 });
  }

  // Switching mode also resets the quantity to a sane default for that mode
  // (100g vs. 1 piece) — only reachable before any macro is typed in, same
  // as the quantity field itself being locked once customMacrosStarted.
  function setCustomMode(mode: "grams" | "unit") {
    setCustomUnitMode(mode);
    setPending((p) => (p?.kind === "custom" ? { kind: "custom", grams: mode === "grams" ? 100 : 1 } : p));
  }

  const customUnitLabelTrimmed = customUnitLabel.trim() || GENERIC_UNIT;

  // What the quantity field means for whichever food is currently pending —
  // "กรัม" for anything gram-based (catalog/label entries, or a custom food
  // in grams mode), otherwise the food's own unit. Reads `pending` straight
  // from the closure rather than taking it as a parameter, since every call
  // site already has it in scope and would otherwise just pass it straight
  // back through.
  function pendingUnitLabel(): string {
    if (!pending) return GRAM_UNIT;
    if (pending.kind === "custom") return customUnitMode === "unit" ? customUnitLabelTrimmed : GRAM_UNIT;
    if (pending.kind === "personal") return pending.food.unitLabel;
    return GRAM_UNIT;
  }

  function handleLabelSubmit(result: FoodLabelResult) {
    setShowScanner(false);
    setPending({ kind: "label", name: result.name, per100g: result.per100g, grams: result.grams });
  }

  async function submitPending() {
    if (!pending) return;
    if (!Number.isFinite(pending.grams) || pending.grams <= 0) {
      setSubmitError(t("errors.invalidGrams"));
      return;
    }
    setSubmitError(null);
    setSaving(true);
    let body: Record<string, unknown>;

    if (pending.kind === "personal") {
      body = { foodId: pending.food.id, grams: pending.grams };
    } else if (pending.kind === "catalog") {
      body = {
        food: {
          name: pending.food.name,
          caloriesPer100g: pending.food.caloriesPer100g,
          proteinPer100g: pending.food.proteinPer100g,
          carbPer100g: pending.food.carbPer100g,
          fatPer100g: pending.food.fatPer100g,
          source: "CATALOG",
        },
        grams: pending.grams,
      };
    } else if (pending.kind === "label") {
      body = {
        food: { name: pending.name, ...pending.per100g, source: "LABEL" },
        grams: pending.grams,
      };
    } else {
      const grams = pending.grams;
      const per100g = per100gFromTotal(
        {
          calories: Number(customCalories) || 0,
          proteinG: Number(customProtein) || 0,
          carbG: Number(customCarb) || 0,
          fatG: Number(customFat) || 0,
        },
        grams
      );
      body = { food: { name: customName.trim(), ...per100g, source: "CUSTOM", unitLabel: pendingUnitLabel() }, grams };
    }
    body.mealType = mealType || null;
    if (!isToday) body.loggedAt = viewDate;

    const res = await fetch("/api/food/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setSaving(false);
    if (res.ok) {
      setPending(null);
      setShowAdd(false);
      setQuery("");
      router.refresh();
    } else {
      setSubmitError(t("errors.saveFailed"));
    }
  }

  async function deleteLog(id: string) {
    setDeleteError(null);
    const res = await fetch(`/api/food/log/${id}`, { method: "DELETE" });
    if (res.ok) {
      router.refresh();
    } else {
      setDeleteError(t("errors.deleteFailed"));
    }
  }

  function startEdit(l: TodayLogEntry) {
    setEditingId(l.id);
    setEditGrams(String(l.grams));
    setEditMealType(l.mealType ?? "");
    setEditError(null);
  }

  async function saveEdit(id: string) {
    const grams = Number(editGrams);
    if (!Number.isFinite(grams) || grams <= 0) {
      setEditError(t("errors.invalidGramsEdit"));
      return;
    }
    setEditError(null);
    setEditSaving(true);
    const res = await fetch(`/api/food/log/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grams, mealType: editMealType || null }),
    });
    setEditSaving(false);
    if (res.ok) {
      setEditingId(null);
      router.refresh();
    } else {
      setEditError(t("errors.editSaveFailed"));
    }
  }

  async function repeatLog(id: string) {
    setDeleteError(null);
    setRepeatingId(id);
    const body: Record<string, unknown> = {};
    if (!isToday) body.loggedAt = viewDate;
    const res = await fetch(`/api/food/log/${id}/repeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setRepeatingId(null);
    if (res.ok) {
      router.refresh();
    } else {
      setDeleteError(t("errors.repeatFailed"));
    }
  }

  // One tap logs every item in the template at once (same mealType/day as
  // whatever's picked in this panel already) — mirrors repeatLog above but
  // fans out over several FoodLog rows server-side in one request instead
  // of copying a single entry.
  async function logTemplate(id: string) {
    setTemplateError(null);
    setLoggingTemplateId(id);
    const body: Record<string, unknown> = { mealType: mealType || null };
    if (!isToday) body.loggedAt = viewDate;
    const res = await fetch(`/api/meal-template/${id}/log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setLoggingTemplateId(null);
    if (res.ok) {
      setShowAdd(false);
      router.refresh();
    } else {
      setTemplateError(t("errors.logTemplateFailed"));
    }
  }

  // Collapses same-dish rows from one photo scan into a single group — see
  // groupLogEntriesByLabel's own comment for why this is label-text-based
  // rather than a unique per-scan id, and why a group that's down to 1 row
  // renders as an ordinary standalone row instead.
  const displayRows = useMemo(() => groupLogEntriesByLabel(todayLogs), [todayLogs]);

  // One logged row's markup — unchanged from before grouping existed, just
  // pulled out so it can be reused both for an ungrouped row and for each
  // row inside an expanded dish group (edit/repeat/delete all still act on
  // that one row exactly as before; grouping is purely a display concern).
  function renderLogRow(l: TodayLogEntry) {
    if (editingId === l.id) {
      return (
        <li key={l.id} className="rounded-xl border border-neutral-800/80 bg-neutral-900/40 px-5 py-4">
          <p className="mb-3 truncate text-sm font-medium text-neutral-200">{l.foodName}</p>
          <div className="mb-2 flex items-center gap-2">
            <label htmlFor={editQuantityInputId} className="text-xs text-neutral-500">
              {isGramUnit(l.unitLabel) ? t("amountGrams") : t("quantityUnit", { unit: l.unitLabel })}
            </label>
            <input
              id={editQuantityInputId}
              type="number"
              min="1"
              value={editGrams}
              onChange={(e) => setEditGrams(e.target.value)}
              className={`${INPUT_CLASS} w-24`}
            />
          </div>
          <div className="mb-2 flex items-center gap-2">
            <label htmlFor={editMealInputId} className="text-xs text-neutral-500">{t("meal")}</label>
            <select
              id={editMealInputId}
              value={editMealType}
              onChange={(e) => setEditMealType(e.target.value)}
              className={`${INPUT_CLASS} w-36`}
            >
              {MEAL_TYPE_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <p className="mb-2 text-xs text-neutral-600">
            {t("editNote.before")}{" "}
            <Link href={`/dashboard/food/library?edit=${l.foodId}`} className="text-lime-400 hover:underline">
              {t("editNote.link")}
            </Link>{" "}
            {t("editNote.after")}
          </p>
          {editError && <p className="mb-2 text-xs text-red-400">{editError}</p>}
          <div className="flex gap-2">
            <Button size="xs" loading={editSaving} loadingLabel={t("saving")} onClick={() => saveEdit(l.id)}>
              {t("save")}
            </Button>
            <Button variant="secondary" size="xs" onClick={() => setEditingId(null)}>
              {t("cancel")}
            </Button>
          </div>
        </li>
      );
    }
    return (
      <li
        key={l.id}
        className="flex items-center justify-between gap-3 rounded-xl border border-neutral-800/80 bg-neutral-900/40 px-5 py-4"
      >
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-sm font-medium text-neutral-200">
            <span className="truncate">{l.foodName}</span>
            {healthFlags.highUricAcid && matchesPurineKeyword(l.foodName) && (
              <span
                title={t("highPurineTitle")}
                className="flex-none rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400"
              >
                {t("highPurineBadge")}
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {Math.round(l.grams)} {l.unitLabel} · {Math.round(l.calories)} kcal · {Math.round(l.proteinG)}p / {Math.round(l.carbG)}c /{" "}
            {Math.round(l.fatG)}f
          </p>
        </div>
        <div className="flex flex-none items-center gap-2.5">
          <button
            onClick={() => repeatLog(l.id)}
            disabled={repeatingId === l.id}
            className="text-neutral-600 transition hover:text-lime-400 disabled:opacity-50"
            title={t("repeat")}
          >
            <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <rect x="7" y="7" width="9" height="9" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
              <path d="M4 13V5.5A1.5 1.5 0 0 1 5.5 4H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
          <button onClick={() => startEdit(l)} className="text-neutral-600 transition hover:text-neutral-300" title={t("edit")}>
            <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <path d="M4 16l.5-2.8L13 4.7l2.3 2.3L6.8 15.5 4 16Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M11.3 6.4l2.3 2.3" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
          <button onClick={() => deleteLog(l.id)} className="text-neutral-600 transition hover:text-red-400" title={t("delete")}>
            <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </li>
    );
  }

  function prevDateKey(dateKey: string): string {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  async function copyPreviousDay() {
    setCopyError(null);
    setCopyingDay(true);
    const res = await fetch("/api/food/log/copy-day", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fromDate: prevDateKey(viewDate), toDate: viewDate }),
    });
    setCopyingDay(false);
    if (res.ok) {
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setCopyError(data.error === "nothing_to_copy" ? t("errors.nothingToCopy") : t("errors.copyFailed"));
    }
  }

  return (
    <div>
      <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
        {/* Header row matches the home page's own download-link convention
            (trend-chart.tsx's "ระยะทางรายสัปดาห์"/period-comparison.tsx's
            cards: a small text link inline next to the title, not a
            separate centered block) rather than inventing a new layout —
            flex-wrap so it drops to its own line on a narrow phone instead
            of squeezing/truncating, same pattern used there. One
            downloadable image from the calorie ring down through every food
            logged that day (grouped by meal) — the same daily-summary share
            card already built for /dashboard/summary (see CLAUDE.md's
            "foodlist" field, added specifically for "send today's food to my
            coach"), just reached directly from the diary with today's/the
            viewed day's date and that field set pre-selected, instead of
            making someone navigate to the configurator and rebuild the same
            3 toggles every time. A real screenshot of this page was
            deliberately not used: the diary has edit/delete icons and
            buttons that aren't meant to be captured, while this route
            renders a clean card with nothing but the numbers. */}
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-xs text-neutral-500">{isToday ? t("eatenToday") : t("selectedDaySummary")}</p>
          <QuickDownloadSheet
            triggerLabel={isToday ? t("downloadTodaySummary") : t("downloadSelectedDaySummary")}
            triggerClassName="whitespace-nowrap text-xs text-neutral-500 transition hover:text-neutral-300"
            sheetTitle={isToday ? t("downloadTodaySummary") : t("downloadSelectedDaySummary")}
            languageLabel={tc("language")}
            hideLogoLabel={tc("hideLogo")}
            downloadLabel={tc("downloadImage")}
            shareLabel={tc("share")}
            generatingLabel={tc("generatingImage")}
            downloadFailedLabel={tc("downloadFailed")}
            previewLoadingLabel={tc("loadingPreview")}
            previewAlt={isToday ? t("downloadTodaySummary") : t("downloadSelectedDaySummary")}
            closeLabel={tc("close")}
            defaultLang={locale === "en" ? "en" : "th"}
            hrefBase={`/api/share/daily-summary?date=${viewDate}&fields=cal,macro,foodlist`}
            // This card is meant to be viewed on its own (sent straight to
            // a coach), not layered onto a story photo — the transparent
            // mode's heavy text outline reads as a cartoonish sticker
            // against whatever a gallery/chat app fills transparent pixels
            // with instead. Use the card's own actual designed background.
            forceTransparent={false}
          />
        </div>
        <NutrientOverview pages={nutrientPages} extraPage={micronutrientPage} />
      </div>

      {showImport && <ImportMealPanel onClose={() => setShowImport(false)} viewDate={viewDate} isToday={isToday} />}
      {showPhotoImport && (
        <div ref={photoImportRef}>
          <PhotoMealPanel onClose={() => setShowPhotoImport(false)} viewDate={viewDate} isToday={isToday} />
        </div>
      )}

      {!showAdd && !showImport && !showPhotoImport ? (
        <div className="mb-6 flex flex-wrap gap-2">
          {/* Primary + first — flagged as the most-used feature, so it gets
              the prominent slot "เพิ่มอาหาร" used to have (see also the
              bottom-nav [+] sheet, which now deep-links straight here). */}
          <Button
            size="lg"
            className="flex-1"
            onClick={() => setShowPhotoImport(true)}
            title={t("photoImportTitle")}
            icon={
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                <path
                  d="M4 8a2 2 0 0 1 2-2h1.5l1-1.5h7l1 1.5H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="13" r="2.6" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            }
          >
            {t("photoImportFromAI")}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="flex-none"
            onClick={() => setShowAdd(true)}
            icon={
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            }
          >
            {t("addFood")}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="flex-none"
            onClick={() => setShowImport(true)}
            title={t("importTitle")}
            icon={
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                <path
                  d="M10 3v8m0 0 3-3m-3 3-3-3M4 14v1a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            }
          >
            {t("importFromAI")}
          </Button>
        </div>
      ) : showAdd ? (
        <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-4">
          {pending ? (
            <div>
              <h3 className="mb-3 text-sm font-medium text-neutral-300">
                {pending.kind === "personal" && pending.food.name}
                {pending.kind === "catalog" && pending.food.name}
                {pending.kind === "label" && pending.name}
                {pending.kind === "custom" && t("addCustomMenu")}
              </h3>

              {pending.kind === "custom" && (
                <div className="mb-3 flex items-center gap-2">
                  <label className="text-xs text-neutral-500">{t("quantityType")}</label>
                  <div className="flex overflow-hidden rounded-lg border border-neutral-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setCustomMode("grams")}
                      disabled={customMacrosStarted}
                      className={`px-2.5 py-1.5 transition disabled:opacity-50 ${
                        customUnitMode === "grams" ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:bg-neutral-800"
                      }`}
                    >
                      {t("grams")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomMode("unit")}
                      disabled={customMacrosStarted}
                      className={`border-l border-neutral-700 px-2.5 py-1.5 transition disabled:opacity-50 ${
                        customUnitMode === "unit" ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:bg-neutral-800"
                      }`}
                    >
                      {t("unitOrServing")}
                    </button>
                  </div>
                  {customUnitMode === "unit" && (
                    <input
                      value={customUnitLabel}
                      onChange={(e) => setCustomUnitLabel(e.target.value)}
                      disabled={customMacrosStarted}
                      placeholder={t("unitPlaceholderExample")}
                      className={`${INPUT_CLASS} w-28 disabled:opacity-50`}
                    />
                  )}
                </div>
              )}

              <div className="mb-3 flex items-center gap-2">
                <label htmlFor={addQuantityInputId} className="text-xs text-neutral-500">
                  {(() => {
                    const unitLabel = pendingUnitLabel();
                    return isGramUnit(unitLabel) ? t("amountGrams") : t("quantityUnit", { unit: unitLabel });
                  })()}
                </label>
                <input
                  id={addQuantityInputId}
                  type="number"
                  min="1"
                  value={pending.grams}
                  disabled={customMacrosStarted}
                  onChange={(e) => setPending({ ...pending, grams: Number(e.target.value) } as PendingFood)}
                  className={`${INPUT_CLASS} w-24 disabled:opacity-50`}
                />
                {customMacrosStarted && (
                  <span className="text-xs text-neutral-600">
                    {t("lockedNote")}
                  </span>
                )}
              </div>

              <div className="mb-3 flex items-center gap-2">
                <label htmlFor={addMealInputId} className="text-xs text-neutral-500">{t("meal")}</label>
                <select id={addMealInputId} value={mealType} onChange={(e) => setMealType(e.target.value)} className={`${INPUT_CLASS} w-36`}>
                  {MEAL_TYPE_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {pending.kind === "custom" && (
                <div className="mb-3 space-y-2">
                  <input
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder={t("foodNamePlaceholder")}
                    className={INPUT_CLASS}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="0"
                      value={customCalories}
                      onChange={(e) => setCustomCalories(e.target.value)}
                      placeholder={t("caloriesPlaceholder")}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="number"
                      min="0"
                      value={customProtein}
                      onChange={(e) => setCustomProtein(e.target.value)}
                      placeholder={t("proteinPlaceholder")}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="number"
                      min="0"
                      value={customCarb}
                      onChange={(e) => setCustomCarb(e.target.value)}
                      placeholder={t("carbPlaceholder")}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="number"
                      min="0"
                      value={customFat}
                      onChange={(e) => setCustomFat(e.target.value)}
                      placeholder={t("fatPlaceholder")}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <p className="text-xs text-neutral-500">
                    {t("enterMacrosFor", { grams: pending.grams || 0, unit: pendingUnitLabel() })}
                  </p>
                </div>
              )}

              {pending.kind !== "custom" && (
                <p className="mb-3 text-xs text-neutral-500">
                  {(() => {
                    const per100g =
                      pending.kind === "personal" ? pending.food : pending.kind === "catalog" ? pending.food : pending.per100g;
                    const m = macrosForGrams(per100g, pending.grams);
                    return t("macroSummary", {
                      kcal: Math.round(m.calories),
                      protein: Math.round(m.proteinG),
                      carb: Math.round(m.carbG),
                      fat: Math.round(m.fatG),
                    });
                  })()}
                </p>
              )}

              {submitError && <p className="mb-3 text-xs text-red-400">{submitError}</p>}

              <div className="flex gap-2">
                <Button
                  onClick={submitPending}
                  disabled={pending.kind === "custom" && !customName.trim()}
                  loading={saving}
                  loadingLabel={t("saving")}
                >
                  {t("save")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPending(null);
                    setSubmitError(null);
                  }}
                >
                  {t("back")}
                </Button>
              </div>
            </div>
          ) : showScanner ? (
            <FoodLabelScanner onSubmit={handleLabelSubmit} onClose={() => setShowScanner(false)} />
          ) : (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-medium text-neutral-300">{t("addFood")}</h3>
                <Button variant="ghost" onClick={() => setShowAdd(false)}>
                  {t("close")}
                </Button>
              </div>
              <div className="mb-2 flex gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("searchPlaceholder")}
                  className={INPUT_CLASS}
                  autoFocus
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-none"
                  onClick={() => setShowScanner(true)}
                  icon={
                    <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                      <path
                        d="M4 8a2 2 0 0 1 2-2h1l.9-1.3h4.2L13 6h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinejoin="round"
                      />
                      <circle cx="10" cy="11" r="2.6" stroke="currentColor" strokeWidth="1.4" />
                    </svg>
                  }
                >
                  {t("scanLabel")}
                </Button>
              </div>

              {!query.trim() && mealTemplates.length > 0 && (
                <div className="mb-3">
                  <p className="mb-1 px-1 text-[11px] text-neutral-600">{t("mealTemplates")}</p>
                  <div className="space-y-1">
                    {mealTemplates.map((tmpl) => (
                      <button
                        key={tmpl.id}
                        onClick={() => logTemplate(tmpl.id)}
                        disabled={loggingTemplateId === tmpl.id}
                        title={tmpl.itemsLabel}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-800/50 disabled:opacity-50"
                      >
                        <span className="min-w-0 truncate text-neutral-200">{tmpl.name}</span>
                        <span className="flex-none text-xs text-neutral-500">
                          {loggingTemplateId === tmpl.id ? t("loggingTemplate") : `${Math.round(tmpl.calories)} kcal`}
                        </span>
                      </button>
                    ))}
                  </div>
                  {templateError && <p className="mt-1 px-1 text-xs text-red-400">{templateError}</p>}
                </div>
              )}

              {!query.trim() && favoritePersonalFoods.length > 0 && (
                <div className="mb-3">
                  <p className="mb-1 px-1 text-[11px] text-neutral-600">{t("favorites")}</p>
                  <div className="space-y-1">
                    {favoritePersonalFoods.map((f) => (
                      <button
                        key={f.id}
                        onClick={() => pickPersonal(f)}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-800/50"
                      >
                        <span className="flex items-center gap-1.5 text-neutral-200">
                          <span className="text-amber-400">★</span>
                          {f.name}
                        </span>
                        <span className="text-xs text-neutral-500">
                          {Math.round(macrosForGrams(f, f.typicalGrams).calories)} kcal/{referenceQuantityLabel(f, f.unitLabel)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!query.trim() && suggestions.length > 0 && (
                <div className="mb-1">
                  <div className="mb-1 flex items-center justify-between px-1">
                    <p className="text-[11px] text-neutral-600">{usingFrequent ? t("frequentMenu") : t("suggestedFromCatalog")}</p>
                    <span className="text-[11px] text-neutral-600">{t("remainingToday", { kcal: Math.round(remainingCalories ?? 0) })}</span>
                  </div>
                  <div className="space-y-1">
                    {suggestions.map((s) => (
                      <button
                        key={usingFrequent ? (s.food as PersonalFood).id : s.food.name}
                        onClick={() => (usingFrequent ? pickPersonal(s.food as PersonalFood) : pickCatalog(s.food as CatalogFood))}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-800/50"
                      >
                        <span className="text-neutral-200">{s.food.name}</span>
                        <span className="text-xs text-neutral-500">
                          {t("kcalProtein", { kcal: Math.round(s.calories), protein: Math.round(s.proteinG) })}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {query.trim() && (
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {personalMatches.length > 0 && (
                    <>
                      <p className="px-1 pt-1 text-[11px] text-neutral-600">{t("frequentMenu")}</p>
                      {personalMatches.map((f) => (
                        <button
                          key={f.id}
                          onClick={() => pickPersonal(f)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-800/50"
                        >
                          <span className="text-neutral-200">{f.name}</span>
                          <span className="text-xs text-neutral-500">
                            {Math.round(macrosForGrams(f, referenceQuantity(f, f.unitLabel)).calories)} kcal/{referenceQuantityLabel(f, f.unitLabel)}
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                  {catalogMatches.length > 0 && (
                    <>
                      <p className="px-1 pt-1 text-[11px] text-neutral-600">{t("suggestedFromCatalog")}</p>
                      {catalogMatches.map((f) => (
                        <button
                          key={f.name}
                          onClick={() => pickCatalog(f)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-800/50"
                        >
                          <span className="text-neutral-200">{f.name}</span>
                          <span className="text-xs text-neutral-500">{t("kcalPer100g", { kcal: Math.round(f.caloriesPer100g) })}</span>
                        </button>
                      ))}
                    </>
                  )}
                  <button
                    onClick={startCustom}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-2 text-left text-sm text-orange-400 hover:bg-neutral-800/50"
                  >
                    <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                      <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                    {t("addCustomQuery", { query: query.trim() })}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {deleteError && <p className="mb-2 text-xs text-red-400">{deleteError}</p>}

      {todayLogs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-800 px-5 py-4 text-center">
          <p className="text-xs text-neutral-600">{t("notLoggedYet")}</p>
          <button
            onClick={copyPreviousDay}
            disabled={copyingDay}
            className="mt-2 text-xs text-lime-400 hover:underline disabled:opacity-50"
          >
            {copyingDay ? t("copying") : t("copyFromPreviousDay")}
          </button>
          {copyError && <p className="mt-1 text-xs text-red-400">{copyError}</p>}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {displayRows.map((row) => {
            if (row.kind === "single") return renderLogRow(row.entry);

            const isExpanded = expandedGroups.has(row.label);
            const groupCalories = row.entries.reduce((sum, e) => sum + e.calories, 0);
            const groupProteinG = row.entries.reduce((sum, e) => sum + e.proteinG, 0);
            const groupCarbG = row.entries.reduce((sum, e) => sum + e.carbG, 0);
            const groupFatG = row.entries.reduce((sum, e) => sum + e.fatG, 0);
            return (
              <li key={`group:${row.label}`} className="rounded-xl border border-neutral-800/80 bg-neutral-900/40">
                <button
                  type="button"
                  onClick={() => toggleGroup(row.label)}
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? t("collapseGroupAriaLabel", { label: row.label })
                      : t("expandGroupAriaLabel", { label: row.label })
                  }
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-neutral-200">{row.label}</p>
                    <p className="mt-1 text-xs text-neutral-500">
                      {t("groupItemCount", { count: row.entries.length })} · {Math.round(groupCalories)} kcal ·{" "}
                      {Math.round(groupProteinG)}p / {Math.round(groupCarbG)}c / {Math.round(groupFatG)}f
                    </p>
                  </div>
                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    className={`h-4 w-4 flex-none text-neutral-500 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                  >
                    <path d="M5 7.5 10 13l5-5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {isExpanded && (
                  <ul className="space-y-2.5 border-t border-neutral-800/80 px-3 py-3">
                    {row.entries.map((l) => renderLogRow(l))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
