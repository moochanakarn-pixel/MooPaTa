import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
import { macrosForGrams } from "@/lib/food";
import { applyActivityBonus, computeTargets, isProfileComplete } from "@/lib/nutrition";
import { getLatestBodyComposition } from "@/lib/body-composition";
import { localDateKey } from "@/lib/streak";
import { DateStrip } from "./date-strip";
import { FoodLogView, type DailyTargets, type MealTemplateSummary, type PersonalFood, type TodayLogEntry } from "./food-log-view";
import { WaterLogCard, type WaterLogEntry } from "./water-log-card";

export default async function FoodPage({ searchParams }: { searchParams: { date?: string; quick?: string } }) {
  const userId = await getSessionUserId();
  if (!userId) redirect("/");
  const t = await getTranslations("food.page");

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayDate = localDateKey(todayStart);

  // The date strip lets you browse (and backfill into) any day this week
  // or earlier — never the future. An invalid or future value just falls
  // back to today rather than erroring, since it only ever comes from our
  // own link/redirect, never a form a person fills in by hand.
  const requestedDate = searchParams.date;
  const viewDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) && requestedDate <= todayDate ? requestedDate : todayDate;
  const [vy, vm, vd] = viewDate.split("-").map(Number);
  const viewDayStart = new Date(vy, vm - 1, vd);
  const viewDayEnd = new Date(viewDayStart);
  viewDayEnd.setDate(viewDayEnd.getDate() + 1);

  const [user, viewDayLogRows, personalFoodRows, viewDayWaterRows, viewDayActivities, foodLogCounts, mealTemplateRows] = await Promise.all([
    db.user.findUnique({ where: { id: userId } }),
    db.foodLog.findMany({
      where: { userId, loggedAt: { gte: viewDayStart, lt: viewDayEnd } },
      orderBy: { loggedAt: "asc" },
      include: { food: true },
    }),
    db.food.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 200 }),
    // Secondary sort by id (cuid, roughly creation-ordered) matters here:
    // a backfilled day's entries all share the exact same loggedAt (noon on
    // that date — see parseBackfillLoggedAt), so loggedAt alone leaves
    // same-day rows in whatever arbitrary order MySQL happens to return
    // them, and WaterLogCard's "undo last entry" button relies on this
    // array's last element actually being the last one added.
    db.waterLog.findMany({
      where: { userId, loggedAt: { gte: viewDayStart, lt: viewDayEnd } },
      orderBy: [{ loggedAt: "asc" }, { id: "asc" }],
    }),
    db.activity.findMany({
      where: { userId, startedAt: { gte: viewDayStart, lt: viewDayEnd } },
      select: { durationSec: true, calories: true },
    }),
    // How many times each food has actually been logged, all-time — the
    // basis for the "เมนูที่กินบ่อย" quick-pick list inside the add-food
    // panel (see FoodLogView). isFavorite drives a separate "เมนูโปรด"
    // section shown ahead of it in that same panel (personalFoodRows
    // already carries isFavorite since its query has no explicit `select`).
    db.foodLog.groupBy({ by: ["foodId"], where: { userId }, _count: { _all: true } }),
    db.mealTemplate.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { items: { include: { food: true }, orderBy: { order: "asc" } } },
    }),
  ]);
  const logCountByFoodId = new Map(foodLogCounts.map((r) => [r.foodId, r._count._all]));

  const mealTemplates: MealTemplateSummary[] = mealTemplateRows.map((tmpl) => ({
    id: tmpl.id,
    name: tmpl.name,
    calories: tmpl.items.reduce((sum, i) => sum + macrosForGrams(i.food, i.grams).calories, 0),
    itemsLabel: tmpl.items.map((i) => `${i.food.name} ${Math.round(i.grams)}${i.food.unitLabel}`).join(", "),
  }));

  const waterLogs: WaterLogEntry[] = viewDayWaterRows.map((w) => ({ id: w.id, ml: w.ml, loggedAtMs: w.loggedAt.getTime() }));

  const todayLogs: TodayLogEntry[] = viewDayLogRows.map((l) => {
    const m = macrosForGrams(l.food, l.grams);
    return {
      id: l.id,
      foodId: l.foodId,
      foodName: l.food.name,
      grams: l.grams,
      mealType: l.mealType,
      calories: m.calories,
      proteinG: m.proteinG,
      carbG: m.carbG,
      fatG: m.fatG,
      sugarG: m.sugarG,
      sodiumMg: m.sodiumMg,
      cholesterolMg: m.cholesterolMg,
      fiberG: m.fiberG,
      unitLabel: l.food.unitLabel,
      groupLabel: l.groupLabel,
    };
  });

  const personalFoods: PersonalFood[] = personalFoodRows.map((f) => ({
    id: f.id,
    name: f.name,
    caloriesPer100g: f.caloriesPer100g,
    proteinPer100g: f.proteinPer100g,
    carbPer100g: f.carbPer100g,
    fatPer100g: f.fatPer100g,
    typicalGrams: f.typicalGrams,
    unitLabel: f.unitLabel,
    logCount: logCountByFoodId.get(f.id) ?? 0,
    isFavorite: f.isFavorite,
  }));

  let targets: DailyTargets | null = null;
  let waterTargetMl: number | null = null;
  if (user) {
    const profile = {
      weightKg: user.weightKg,
      heightCm: user.heightCm,
      age: user.age,
      sex: user.sex,
      activityLevel: user.activityLevel,
      goal: user.nutritionGoal,
      goalRateKgPerWeek: user.goalRateKgPerWeek,
    };
    if (isProfileComplete(profile)) {
      const latestBodyComposition = await getLatestBodyComposition(userId);
      const macroPrefs = { proteinGPerKg: user.proteinGPerKg, fatPercentOfCalories: user.fatPercentOfCalories };
      const t = applyActivityBonus(computeTargets(profile, latestBodyComposition, macroPrefs), viewDayActivities);
      targets = {
        targetCalories: t.targetCalories,
        proteinG: t.proteinG,
        carbG: t.carbG,
        fatG: t.fatG,
        carbBonusG: t.carbBonusG,
        proteinBonusG: t.proteinBonusG,
      };
      waterTargetMl = t.waterMl;
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <Link
        href="/dashboard"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-neutral-500 transition hover:text-neutral-300"
      >
        <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
          <path d="M13 4 7 10l6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t("backToOverview")}
      </Link>

      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h1 className="text-xl font-bold">{t("title")}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href="/dashboard/food/history" className="whitespace-nowrap text-xs text-neutral-500 transition hover:text-neutral-300">
            {t("history")}
          </Link>
          <Link href="/dashboard/portion-guide" className="whitespace-nowrap text-xs text-neutral-500 transition hover:text-neutral-300">
            {t("portionGuide")}
          </Link>
          <Link href="/dashboard/food/library" className="whitespace-nowrap text-xs text-neutral-500 transition hover:text-neutral-300">
            {t("library")}
          </Link>
        </div>
      </div>
      <p className="mb-4 text-sm text-neutral-500">
        {targets ? (
          <>
            {t("compareAgainst")}{" "}
            <Link href="/dashboard/nutrition" className="text-lime-400 hover:underline">
              {t("nutritionLink")}
            </Link>
          </>
        ) : (
          <>
            {t("noTargetYet")}{" "}
            <Link href="/dashboard/settings" className="text-lime-400 hover:underline">
              {t("fillProfileLink")}
            </Link>{" "}
            {t("toCompare")}
          </>
        )}
      </p>

      <DateStrip selectedDate={viewDate} todayDate={todayDate} />

      <WaterLogCard
        todayLogs={waterLogs}
        targetMl={waterTargetMl}
        viewDate={viewDate}
        isToday={viewDate === todayDate}
      />

      <FoodLogView
        todayLogs={todayLogs}
        personalFoods={personalFoods}
        targets={targets}
        viewDate={viewDate}
        isToday={viewDate === todayDate}
        healthFlags={{
          highCholesterol: user?.healthFlagHighCholesterol ?? false,
          highUricAcid: user?.healthFlagHighUricAcid ?? false,
        }}
        mealTemplates={mealTemplates}
        autoOpenPhoto={searchParams.quick === "photo"}
      />
    </main>
  );
}
