import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
import { loadShareFonts } from "@/lib/share-fonts";
import { macrosForGrams } from "@/lib/food";
import { applyActivityBonus, computeTargets, isProfileComplete } from "@/lib/nutrition";
import { getLatestBodyComposition } from "@/lib/body-composition";
import { buildDayCounts, computeStreak, localDateKey } from "@/lib/streak";
import { activityTypeLabel, formatDistanceKm, formatDuration } from "@/lib/format";
import { cardStyle, iconCircleStyle, rowCardStyle, titleStyle } from "@/lib/share-card-styles";
import { contentTypeForAvatarPath, readAvatarFile } from "@/lib/avatar-storage";
import { parseShareLang, shareT } from "@/lib/share-card-i18n";

const CAL_RING_SIZE = 320;
const CAL_RING_STROKE = 26;
const CAL_RING_RADIUS = (CAL_RING_SIZE - CAL_RING_STROKE) / 2;
const CAL_RING_CIRCUMFERENCE = 2 * Math.PI * CAL_RING_RADIUS;

const ALL_FIELDS = ["cal", "macro", "foodlist", "water", "exercise", "goal", "streak", "heatmap", "weight"] as const;
type FieldId = (typeof ALL_FIELDS)[number];

// A day rarely has more than this many logged items in practice (3-5 meals
// x a handful of foods each) — generous enough that real usage almost
// never hits it, but bounded so a pathological day (or someone logging
// every single ingredient separately) can't produce an unreasonably tall
// image (the canvas height is computed from content below, so this isn't
// needed to prevent clipping/overlap the way MAX_LIST_SETS is for the
// activity card — it's just a sane upper bound on how long one card's
// worth of scrolling should be). Same "truncate visibly, never silently"
// rule as that card's MAX_LIST_SETS either way.
const MAX_FOOD_ITEMS = 16;
const MEAL_ORDER = ["BREAKFAST", "LUNCH", "DINNER", "SNACK", ""] as const;

// This card's blocks column was always a fixed 1080×1920 canvas, laid out
// with justifyContent: "space-around" (see cardStyle's module comment) —
// that only avoids overlap as long as the canvas is at least as tall as
// the blocks' actual combined content, which was never checked. With
// enough optional fields enabled and enough rows in each (several
// activities, a multi-sport monthly goal, a long foodlist — see below),
// their combined height can exceed 1920, and space-around's "extra space
// to distribute between blocks" goes negative. Satori doesn't clip at the
// canvas edge for that; it lays the blocks out with negative gaps, so they
// render visibly overlapping each other instead of just running off the
// bottom. Found by seeding a day with 4 activities + a monthly goal + an
// active streak + a weigh-in (no foodlist even needed) and requesting all
// fields at once — reproducible on a normally busy day, not a contrived
// edge case.
//
// Same fix as the activity card's ?style=list (src/app/api/share/[id]):
// estimate each enabled block's height ahead of render (Satori has no
// layout-measurement API to ask after the fact) and size the canvas to
// fit, falling back to the original fixed 1920 for the common case where
// everything already fits comfortably. Every constant below leans generous
// for the same reason as that file's — a little unused space at the
// bottom is harmless, a clipped/overlapping card isn't.
const CARD_MIN_HEIGHT = 1920;
const OUTER_PADDING = 128; // 64 top + 64 bottom (the root div's `padding: 64`)
const HEADER_HEIGHT = 180; // avatar/greeting row + badge pill
const BLOCKS_MARGIN = 64; // the blocks column's own marginTop(32) + marginBottom(32)
const BLOCK_GAP = 40; // matches the blocks column's own `gap: 40`
const FOOTER_HEIGHT = 40; // domain line

const CAL_BLOCK_HEIGHT = 420;
const MACRO_BLOCK_HEIGHT = 260;
const WATER_BLOCK_HEIGHT = 200;
const EXERCISE_BASE_HEIGHT = 150;
const EXERCISE_ROW_HEIGHT = 95; // per activity row (capped at 4 — see the "exercise" block below)
const GOAL_BASE_HEIGHT = 150;
const GOAL_ROW_HEIGHT = 90; // per ActivityGoal row
const HEATMAP_BLOCK_HEIGHT = 190;
const STREAK_BLOCK_HEIGHT = 180;
const WEIGHT_BLOCK_HEIGHT = 180;
const FOODLIST_BASE_HEIGHT = 150;
const FOODLIST_MEAL_HEADER_HEIGHT = 64; // per meal-group pill badge (incl. its own marginBottom)
const FOODLIST_ITEM_HEIGHT = 120; // per visible food-log row (name+qty line, kcal+p/c/f line, padding)
const FOODLIST_GROUP_GAP = 16; // matches the foodlist block's own inter-group `gap`
const FOODLIST_TRUNCATED_HEIGHT = 40; // the "+N not shown" line, only when truncated

function mealLabel(t: ReturnType<typeof shareT>, key: string): string {
  switch (key) {
    case "BREAKFAST":
      return t.mealBreakfastLabel;
    case "LUNCH":
      return t.mealLunchLabel;
    case "DINNER":
      return t.mealDinnerLabel;
    case "SNACK":
      return t.mealSnackLabel;
    default:
      return t.mealUnspecifiedLabel;
  }
}

function isFieldId(v: string): v is FieldId {
  return (ALL_FIELDS as readonly string[]).includes(v);
}

// "YYYY-MM-DD" -> local noon that day, same convention as
// parseBackfillLoggedAt (never a future date, never absurdly old).
function parseDateParam(v: string | null): Date | null {
  if (!v) return new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  if (Number.isNaN(date.getTime()) || date.getMonth() !== m - 1) return null;
  if (localDateKey(date) > localDateKey(new Date())) return null;
  return date;
}

// 7 booleans (oldest to newest, ending at `endDate`) — any food logged that
// day or not. Deliberately separate from buildDayCounts (src/lib/streak.ts):
// that one always ends at "today" (shared with the streak card/heatmap
// which are always current), but this card can render a past day (the
// summary page's date picker), so the 7-day window has to end at whatever
// day was requested instead.
function buildWeekDots(dates: Date[], endDate: Date): boolean[] {
  const loggedDays = new Set(dates.map((d) => localDateKey(d)));
  const dots: boolean[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(endDate);
    d.setDate(d.getDate() - i);
    dots.push(loggedDays.has(localDateKey(d)));
  }
  return dots;
}

// A downloadable, story-ratio (1080x1920) daily summary card — replaces
// the old CSV export from the dashboard. Same next/og renderer as the
// existing period/nutrition share cards (see src/app/api/share/period/route.tsx),
// just built for one specific day and with the set of blocks + their order
// chosen by the caller instead of fixed. This card's own gradient (warm
// orange/brown, matching the app's brand color) and header (user's own
// avatar/name instead of just the app wordmark) are specific to this route
// — the period/nutrition cards keep their original dark navy/green look
// unless asked to match separately. Blocks with genuinely no data for the
// day (no activity logged, no weight logged, no monthly goal set) are
// silently skipped rather than showing an empty prompt in what's meant to
// be a shareable image.
export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) {
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(req.url);
  const date = parseDateParam(url.searchParams.get("date"));
  if (!date) {
    return new Response("Invalid date", { status: 400 });
  }

  const fieldsParam = url.searchParams.get("fields");
  const requested = fieldsParam
    ? fieldsParam
        .split(",")
        .map((f) => f.trim())
        .filter(isFieldId)
    : [...ALL_FIELDS];
  const fields = requested.length > 0 ? requested : [...ALL_FIELDS];
  // Same ?bg=transparent option as the activity share card
  // (src/app/api/share/[id]/route.tsx) — drop the card's own gradient so it
  // can be dropped onto an IG/Line story photo instead of always carrying
  // its own backdrop.
  const transparent = url.searchParams.get("bg") === "transparent";
  const lang = parseShareLang(url.searchParams);
  const t = shareT(lang);
  const dateLocale = lang === "en" ? "en-US" : "th-TH";

  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);
  const isToday = localDateKey(date) === localDateKey(new Date());

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) {
    return new Response("Not found", { status: 404 });
  }

  const needStreak = fields.includes("streak");
  const needHeatmap = fields.includes("heatmap");
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
  const weekStart = new Date(dayStart);
  weekStart.setDate(weekStart.getDate() - 6);

  // Whether the "goal" block is even requested is only known after this
  // query — unlike the other conditional queries below, which key off a
  // boolean computed from fields alone, needGoal also needs to know if the
  // user has any ActivityGoal rows at all (fields.includes("goal") isn't
  // enough by itself, same as the old `!!user.monthlyGoalKm` check).
  const activityGoals = fields.includes("goal") ? await db.activityGoal.findMany({ where: { userId } }) : [];
  const needGoal = activityGoals.length > 0;

  const [foodLogs, waterAgg, activities, weightLogs, streakFoodLogs, monthDistanceByType, weekFoodLogs] = await Promise.all([
    db.foodLog.findMany({ where: { userId, loggedAt: { gte: dayStart, lte: dayEnd } }, include: { food: true } }),
    db.waterLog.aggregate({ where: { userId, loggedAt: { gte: dayStart, lte: dayEnd } }, _sum: { ml: true } }),
    db.activity.findMany({ where: { userId, startedAt: { gte: dayStart, lte: dayEnd } }, orderBy: { startedAt: "asc" } }),
    db.weightLog.findMany({ where: { userId, loggedAt: { lte: dayEnd } }, orderBy: { loggedAt: "desc" }, take: 2 }),
    needStreak
      ? db.foodLog.findMany({
          where: { userId, loggedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
          select: { loggedAt: true },
        })
      : Promise.resolve([]),
    needGoal
      ? db.activity.groupBy({
          by: ["type"],
          where: { userId, startedAt: { gte: monthStart, lte: dayEnd } },
          _sum: { distanceMeters: true },
        })
      : Promise.resolve([]),
    needHeatmap
      ? db.foodLog.findMany({ where: { userId, loggedAt: { gte: weekStart, lte: dayEnd } }, select: { loggedAt: true } })
      : Promise.resolve([]),
  ]);

  const macros = foodLogs.reduce(
    (acc, l) => {
      const m = macrosForGrams(l.food, l.grams);
      acc.calories += m.calories;
      acc.proteinG += m.proteinG;
      acc.carbG += m.carbG;
      acc.fatG += m.fatG;
      return acc;
    },
    { calories: 0, proteinG: 0, carbG: 0, fatG: 0 }
  );
  const waterMl = waterAgg._sum.ml ?? 0;

  // Group this day's food logs by meal (fixed breakfast → lunch → dinner →
  // snack → unspecified order, matching the diary page), chronological
  // within each meal, capped at MAX_FOOD_ITEMS total across the whole day.
  const byMeal = new Map<string, typeof foodLogs>();
  for (const log of foodLogs) {
    const key = log.mealType ?? "";
    const bucket = byMeal.get(key);
    if (bucket) bucket.push(log);
    else byMeal.set(key, [log]);
  }
  for (const bucket of byMeal.values()) bucket.sort((a, b) => a.loggedAt.getTime() - b.loggedAt.getTime());
  let foodItemsShown = 0;
  let foodItemsTruncated = 0;
  const mealGroups: { mealKey: string; items: typeof foodLogs }[] = [];
  for (const key of MEAL_ORDER) {
    const items = byMeal.get(key);
    if (!items || items.length === 0) continue;
    const remaining = MAX_FOOD_ITEMS - foodItemsShown;
    if (remaining <= 0) {
      foodItemsTruncated += items.length;
      continue;
    }
    const visible = items.slice(0, remaining);
    foodItemsShown += visible.length;
    foodItemsTruncated += items.length - visible.length;
    mealGroups.push({ mealKey: key, items: visible });
  }

  const profile = {
    weightKg: user.weightKg,
    heightCm: user.heightCm,
    age: user.age,
    sex: user.sex,
    activityLevel: user.activityLevel,
    goal: user.nutritionGoal,
    goalRateKgPerWeek: user.goalRateKgPerWeek,
  };
  let targetCalories: number | null = null;
  let targetWaterMl: number | null = null;
  if (isProfileComplete(profile)) {
    const latestBodyComposition = await getLatestBodyComposition(userId);
    const macroPrefs = { proteinGPerKg: user.proteinGPerKg, fatPercentOfCalories: user.fatPercentOfCalories };
    const today = applyActivityBonus(
      computeTargets(profile, latestBodyComposition, macroPrefs),
      activities.map((a) => ({ durationSec: a.durationSec, calories: a.calories }))
    );
    targetCalories = today.targetCalories;
    targetWaterMl = today.waterMl;
  }

  let streak: number | null = null;
  if (needStreak) {
    const days = buildDayCounts(
      streakFoodLogs.map((l) => l.loggedAt),
      30
    );
    streak = computeStreak(days).current;
  }

  const [latestWeight, prevWeight] = weightLogs;
  const weightDelta = latestWeight && prevWeight ? latestWeight.weightKg - prevWeight.weightKg : null;

  const monthDistanceMapByType = new Map(monthDistanceByType.map((row) => [row.type, row._sum.distanceMeters ?? 0]));
  const goalRows = activityGoals.map((g) => {
    const distanceM = monthDistanceMapByType.get(g.activityType) ?? 0;
    return {
      activityType: g.activityType,
      goalKm: g.goalKm,
      distanceM,
      pct: Math.max(0, Math.min(100, (distanceM / 1000 / g.goalKm) * 100)),
    };
  });
  const weekDots = needHeatmap ? buildWeekDots(weekFoodLogs.map((l) => l.loggedAt), date) : [];

  const dateLabel =
    (isToday ? t.todayPrefix : "") + date.toLocaleDateString(dateLocale, { day: "numeric", month: "short", year: "numeric" });

  const macroShares = [
    { label: t.proteinLabel, grams: macros.proteinG, kcal: macros.proteinG * 4, color: "#38bdf8" },
    { label: t.carbLabel, grams: macros.carbG, kcal: macros.carbG * 4, color: "#f59e0b" },
    { label: t.fatLabel, grams: macros.fatG, kcal: macros.fatG * 9, color: "#f43f5e" },
  ];
  const macroKcalTotal = macroShares.reduce((s, m) => s + m.kcal, 0) || 1;

  // Self-uploaded avatar (avatarPath) takes priority for display over
  // avatarUrl everywhere else in the app (see dashboard header) — same
  // rule here. It's a private file (only ever served through the
  // auth-gated GET /api/avatar route), so next/og can't just fetch it by
  // URL like it does for a Google avatarUrl; read the bytes directly and
  // embed as a data URI instead. Run alongside the font load rather than
  // after it (readAvatarFile already swallows its own errors into `null`,
  // so it never rejects and can't be mistaken for a font-load failure
  // below) — same Promise.all pattern the single-activity share card
  // ([id]/route.tsx) already uses for its own font + logo loads.
  const avatarPromise: Promise<string | null> = user.avatarPath
    ? readAvatarFile(user.avatarPath).then((buf) =>
        buf ? `data:${contentTypeForAvatarPath(user.avatarPath!)};base64,${buf.toString("base64")}` : null
      )
    : Promise.resolve(user.avatarUrl ?? null);

  let fonts;
  let avatarSrc: string | null;
  try {
    [fonts, avatarSrc] = await Promise.all([loadShareFonts(), avatarPromise]);
  } catch (err) {
    console.error("Daily summary share card: font load failed", err);
    return new Response(
      `Share card unavailable: could not load fonts (${err instanceof Error ? err.message : String(err)})`,
      { status: 500 }
    );
  }

  const pct = targetCalories ? Math.max(0, Math.min(100, (macros.calories / targetCalories) * 100)) : 0;

  // Same "no background to lean on" legibility fix as the activity share
  // card (src/app/api/share/[id]/route.tsx) — every text element gets a
  // shadow only when the card's own backdrop is gone. Explicitly "none"
  // rather than omitted: an `undefined` textShadow value (not just a
  // missing key) crashes satori — see that file's comment for the full
  // explanation of why, and for why this is a tight multi-directional
  // outline + soft glow rather than a single blur: a single blur only
  // helps against a dark photo, verified by compositing onto solid
  // white/black — against white even the biggest bold text was nearly
  // invisible with the old single-shadow value.
  const textShadow = transparent
    ? "-2px -2px 3px rgba(0,0,0,0.9), 2px -2px 3px rgba(0,0,0,0.9), -2px 2px 3px rgba(0,0,0,0.9), 2px 2px 3px rgba(0,0,0,0.9), 0 0 20px rgba(0,0,0,0.6)"
    : "none";
  // Same reasoning as textShadow: the badge pill reads as a barely-there
  // tint once the card's own dark backdrop is gone, so alpha is boosted
  // only in transparent mode — see [id]/route.tsx's identical `badgeBg`.
  const badgeBg = (rgb: string) => (transparent ? `rgba(${rgb},0.55)` : `rgba(${rgb},0.15)`);

  // Each block is a small JSX fragment plus the flag that decides whether
  // it's worth showing at all — built once, then filtered/ordered by the
  // caller's `fields` list so "no data for this block" and "user turned
  // it off" both just mean "skip it".
  const blocks: Partial<Record<FieldId, { show: boolean; node: JSX.Element }>> = {
    cal: {
      show: true,
      node: (
        <div key="cal" style={rowCardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 44 }}>
            <div style={{ display: "flex", position: "relative", width: CAL_RING_SIZE, height: CAL_RING_SIZE }}>
              <svg width={CAL_RING_SIZE} height={CAL_RING_SIZE} viewBox={`0 0 ${CAL_RING_SIZE} ${CAL_RING_SIZE}`}>
                <circle
                  cx={CAL_RING_SIZE / 2}
                  cy={CAL_RING_SIZE / 2}
                  r={CAL_RING_RADIUS}
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth={CAL_RING_STROKE}
                  fill="none"
                />
                <circle
                  cx={CAL_RING_SIZE / 2}
                  cy={CAL_RING_SIZE / 2}
                  r={CAL_RING_RADIUS}
                  stroke="#fc4c02"
                  strokeWidth={CAL_RING_STROKE}
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={CAL_RING_CIRCUMFERENCE}
                  strokeDashoffset={CAL_RING_CIRCUMFERENCE * (1 - pct / 100)}
                  transform={`rotate(-90 ${CAL_RING_SIZE / 2} ${CAL_RING_SIZE / 2})`}
                />
              </svg>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: CAL_RING_SIZE,
                  height: CAL_RING_SIZE,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <span style={{ fontSize: 66, fontWeight: 700, color: "white", textAlign: "center", textShadow }}>
                  {Math.round(macros.calories).toLocaleString(dateLocale)}
                </span>
                <span style={{ fontSize: 26, color: "#a3a3a3", textShadow }}>kcal</span>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span style={{ fontSize: 32, color: "#d4d4d4", textShadow }}>
                {targetCalories ? t.fromTargetKcal(targetCalories.toLocaleString(dateLocale)) : t.todayCaloriesLabel}
              </span>
              {targetCalories && (
                <span style={{ fontSize: 27, color: "#8f8f8a", textShadow }}>
                  {macros.calories <= targetCalories
                    ? t.remainingKcal(Math.round(targetCalories - macros.calories).toLocaleString(dateLocale))
                    : t.overTargetKcal(Math.round(macros.calories - targetCalories).toLocaleString(dateLocale))}
                </span>
              )}
            </div>
          </div>
        </div>
      ),
    },
    macro: {
      show: true,
      node: (
        <div key="macro" style={cardStyle}>
          <span style={{ ...titleStyle, textShadow }}>{t.macroTitle}</span>
          <div style={{ display: "flex", height: 28, borderRadius: 999, overflow: "hidden", marginTop: 22 }}>
            {macroShares.map((m) => (
              <div key={m.label} style={{ display: "flex", width: `${(m.kcal / macroKcalTotal) * 100}%`, background: m.color }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 44, marginTop: 26 }}>
            {macroShares.map((m) => (
              <div key={m.label} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ display: "flex", width: 18, height: 18, borderRadius: 999, background: m.color }} />
                <span style={{ fontSize: 27, color: "#b5b5b0", textShadow }}>{m.label}</span>
                <span style={{ fontSize: 30, fontWeight: 700, color: "white", textShadow }}>{t.gramsValue(Math.round(m.grams))}</span>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    foodlist: {
      show: foodLogs.length > 0,
      node: (
        <div key="foodlist" style={cardStyle}>
          <span style={{ ...titleStyle, textShadow }}>{t.foodListTitle}</span>
          <div style={{ display: "flex", flexDirection: "column", gap: FOODLIST_GROUP_GAP, marginTop: 28 }}>
            {mealGroups.map((g) => (
              <div key={g.mealKey || "none"} style={{ display: "flex", flexDirection: "column" }}>
                {/* Pill badge rather than plain text — ties this heading to
                    the same rounded-pill language as the card's top
                    "สรุปผลประจำวัน" badge instead of introducing a new motif,
                    and separates each meal's items more clearly than a bare
                    colored label did. */}
                <div
                  style={{
                    display: "flex",
                    alignSelf: "flex-start",
                    padding: "7px 20px",
                    borderRadius: 999,
                    background: badgeBg("252,76,2"),
                    marginBottom: 16,
                  }}
                >
                  <span style={{ fontSize: 23, fontWeight: 700, color: "#fc4c02", textShadow, letterSpacing: 0.3 }}>
                    {mealLabel(t, g.mealKey)}
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  {g.items.map((item, i) => {
                    const m = macrosForGrams(item.food, item.grams);
                    const isLast = i === g.items.length - 1;
                    return (
                      // Each row: name/quantity on top, kcal + a p/c/f dot
                      // for each macro below — the dot colors are the exact
                      // same #38bdf8/#f59e0b/#f43f5e used by the "macro"
                      // block's own legend above, so a glance at either
                      // block reads the same color as the same macro.
                      <div
                        key={item.id}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                          paddingTop: 18,
                          paddingBottom: 18,
                          borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 20 }}>
                          <span style={{ fontSize: 26, fontWeight: 600, color: "#e8e8e3", textShadow }}>{item.food.name}</span>
                          <span style={{ fontSize: 21, color: "#8f8f8a", textShadow, whiteSpace: "nowrap" }}>
                            {Math.round(item.grams)} {item.food.unitLabel}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                          <span style={{ fontSize: 23, fontWeight: 700, color: "#fc4c02", textShadow }}>
                            {Math.round(m.calories)} kcal
                          </span>
                          <MacroDot color="#38bdf8" value={Math.round(m.proteinG)} suffix="p" textShadow={textShadow} />
                          <MacroDot color="#f59e0b" value={Math.round(m.carbG)} suffix="c" textShadow={textShadow} />
                          <MacroDot color="#f43f5e" value={Math.round(m.fatG)} suffix="f" textShadow={textShadow} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {foodItemsTruncated > 0 && (
              <span style={{ fontSize: 22, color: "#8f8f8a", textShadow }}>{t.foodListTruncatedNote(foodItemsTruncated)}</span>
            )}
          </div>
        </div>
      ),
    },
    water: {
      show: true,
      node: (
        <div key="water" style={{ ...rowCardStyle, alignItems: "center" }}>
          <div style={iconCircleStyle("rgba(56,189,248,0.16)")}>
            <WaterIcon />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 42, fontWeight: 700, color: "white", textShadow }}>
              {targetWaterMl
                ? t.litersOfTarget((waterMl / 1000).toFixed(1), (targetWaterMl / 1000).toFixed(1))
                : t.litersValue((waterMl / 1000).toFixed(1))}
            </span>
            <span style={{ fontSize: 26, color: "#9c9c97", textShadow }}>{t.todayWaterLabel}</span>
          </div>
        </div>
      ),
    },
    exercise: {
      show: activities.length > 0,
      node: (
        <div key="exercise" style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ ...titleStyle, textShadow }}>{t.exerciseTitle}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 22, marginTop: 22 }}>
            {activities.slice(0, 4).map((a, i) => (
              <div key={a.id ?? i} style={{ display: "flex", alignItems: "center", gap: 22 }}>
                <div style={{ ...iconCircleStyle("rgba(252,76,2,0.16)"), width: 68, height: 68 }}>
                  <RunIcon />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 30, fontWeight: 700, color: "white", textShadow }}>{activityTypeLabel(a.type, lang)}</span>
                  <span style={{ fontSize: 25, color: "#9c9c97", textShadow }}>
                    {[
                      a.distanceMeters ? formatDistanceKm(a.distanceMeters, user.unitSystem, lang) : null,
                      formatDuration(a.durationSec, lang),
                      a.calories ? `${Math.round(a.calories)} kcal` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    goal: {
      show: needGoal,
      node: (
        <div key="goal" style={cardStyle}>
          <span style={{ ...titleStyle, textShadow }}>{t.monthlyGoalTitle}</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 26, marginTop: 22 }}>
            {goalRows.map((g) => (
              <div key={g.activityType} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                  <span style={{ fontSize: 27, fontWeight: 700, color: "white", textShadow }}>{activityTypeLabel(g.activityType, lang)}</span>
                  <span style={{ fontSize: 24, color: "#9c9c97", textShadow }}>
                    {formatDistanceKm(g.distanceM, user.unitSystem, lang)} / {formatDistanceKm(g.goalKm * 1000, user.unitSystem, lang)}
                  </span>
                </div>
                <div style={{ display: "flex", height: 20, borderRadius: 999, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                  <div style={{ display: "flex", width: `${g.pct}%`, background: "linear-gradient(90deg, #fc4c02, #ff8a3d)" }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    heatmap: {
      show: needHeatmap,
      node: (
        <div key="heatmap" style={cardStyle}>
          <span style={{ ...titleStyle, textShadow }}>{t.consistencyTitle}</span>
          <div style={{ display: "flex", gap: 14, marginTop: 24 }}>
            {weekDots.map((logged, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  flex: 1,
                  height: 48,
                  borderRadius: 12,
                  background: logged ? "#fc4c02" : "rgba(255,255,255,0.08)",
                }}
              />
            ))}
          </div>
        </div>
      ),
    },
    streak: {
      show: streak !== null && streak > 0,
      node: (
        <div key="streak" style={{ ...rowCardStyle, alignItems: "center" }}>
          <div style={iconCircleStyle("rgba(252,76,2,0.16)")}>
            <FlameIcon />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 42, fontWeight: 700, color: "white", textShadow }}>{t.streakDays(streak ?? 0)}</span>
            <span style={{ fontSize: 26, color: "#9c9c97", textShadow }}>{t.foodStreakLabel}</span>
          </div>
        </div>
      ),
    },
    weight: {
      show: !!latestWeight,
      node: (
        <div key="weight" style={{ ...rowCardStyle, alignItems: "center" }}>
          <div style={iconCircleStyle("rgba(163,230,53,0.15)")}>
            <ScaleIcon />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 42, fontWeight: 700, color: "white", textShadow }}>
              {latestWeight ? t.kgValue(latestWeight.weightKg.toFixed(1)) : t.noDataDash}
            </span>
            <span style={{ fontSize: 26, color: "#9c9c97", textShadow }}>
              {weightDelta !== null
                ? t.weightDeltaFromPrev(t.kgValue(`${weightDelta > 0 ? "+" : ""}${weightDelta.toFixed(1)}`))
                : t.latestWeightLabel}
            </span>
          </div>
        </div>
      ),
    },
  };

  const shownFieldIds = fields.filter((f) => blocks[f]?.show);
  const orderedBlocks = shownFieldIds.map((f) => blocks[f]!);

  const blockHeight: Record<FieldId, number> = {
    cal: CAL_BLOCK_HEIGHT,
    macro: MACRO_BLOCK_HEIGHT,
    foodlist:
      FOODLIST_BASE_HEIGHT +
      mealGroups.length * FOODLIST_MEAL_HEADER_HEIGHT +
      foodItemsShown * FOODLIST_ITEM_HEIGHT +
      Math.max(0, mealGroups.length - 1) * FOODLIST_GROUP_GAP +
      (foodItemsTruncated > 0 ? FOODLIST_TRUNCATED_HEIGHT : 0),
    water: WATER_BLOCK_HEIGHT,
    exercise: EXERCISE_BASE_HEIGHT + Math.min(activities.length, 4) * EXERCISE_ROW_HEIGHT,
    goal: GOAL_BASE_HEIGHT + goalRows.length * GOAL_ROW_HEIGHT,
    streak: STREAK_BLOCK_HEIGHT,
    heatmap: HEATMAP_BLOCK_HEIGHT,
    weight: WEIGHT_BLOCK_HEIGHT,
  };
  const estimatedHeight =
    OUTER_PADDING +
    HEADER_HEIGHT +
    BLOCKS_MARGIN +
    FOOTER_HEIGHT +
    shownFieldIds.reduce((sum, f) => sum + blockHeight[f], 0) +
    Math.max(0, shownFieldIds.length - 1) * BLOCK_GAP;
  const cardHeight = Math.max(CARD_MIN_HEIGHT, Math.round(estimatedHeight));

  const image = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: transparent ? "transparent" : "linear-gradient(160deg, #1a0a04 0%, #2e1206 45%, #1c0e05 100%)",
          padding: 64,
          fontFamily: "Noto Sans Thai",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {avatarSrc ? (
            <img src={avatarSrc} width={80} height={80} style={{ borderRadius: 22 }} />
          ) : (
            <div
              style={{
                width: 80,
                height: 80,
                borderRadius: 22,
                background: "linear-gradient(135deg, #fc4c02, #ff8a3d)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 36,
                fontWeight: 700,
                color: "white",
              }}
            >
              {(user.name ?? "?").charAt(0)}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 38, fontWeight: 700, color: "white", textShadow }}>{t.greeting(user.name ?? t.defaultName)}</span>
            <span style={{ fontSize: 22, color: "#c9a68f", textShadow }}>MooPaTa · {dateLabel}</span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            marginTop: 28,
            padding: "10px 24px",
            borderRadius: 999,
            background: badgeBg("163,230,53"),
            color: "#a3e635",
            fontSize: 26,
            fontWeight: 700,
            textShadow,
          }}
        >
          {t.dailySummaryBadge}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            justifyContent: orderedBlocks.length > 1 ? "space-around" : "center",
            gap: 40,
            marginTop: 32,
            marginBottom: 32,
          }}
        >
          {orderedBlocks.map((b) => b.node)}
        </div>

        <div style={{ display: "flex", justifyContent: "center", fontSize: 22, color: "rgba(255,255,255,0.35)", textShadow }}>
          moopata.mcnkth.com
        </div>
      </div>
    ),
    { width: 1080, height: cardHeight, fonts }
  );

  const buffer = await image.arrayBuffer();
  return new Response(buffer, {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(buffer.byteLength),
      "Content-Disposition": `attachment; filename="moopata-summary-${localDateKey(date)}.png"`,
      // Short private cache keyed by the full URL (which already encodes
      // date/fields/bg/lang) so re-previewing a combo already generated in
      // the configurator reuses it instead of re-rendering through Satori
      // — see api/share/[id]/route.tsx's fuller comment on the same header.
      "Cache-Control": "private, max-age=120",
    },
  });
}

// One "● Np" chip used per macro on each foodlist item row — pulled out
// since it repeats 3x per item (up to MAX_FOOD_ITEMS times total) and takes
// the same 3 args every time bar the color/value/suffix.
function MacroDot({ color, value, suffix, textShadow }: { color: string; value: number; suffix: string; textShadow: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
      <div style={{ display: "flex", width: 9, height: 9, borderRadius: 999, background: color }} />
      <span style={{ fontSize: 21, color: "#b5b5b0", textShadow }}>
        {value}
        {suffix}
      </span>
    </div>
  );
}

function WaterIcon() {
  return (
    <svg width="42" height="42" viewBox="0 0 20 20" fill="none">
      <path
        d="M10 2.5c2.8 3.6 6 8 6 11.3a6 6 0 0 1-12 0c0-3.3 3.2-7.7 6-11.3Z"
        stroke="#38bdf8"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RunIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 20 20" fill="none">
      <path d="M4 16 8 9l3 3 5-7" stroke="#fc4c02" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 5h3v3" stroke="#fc4c02" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FlameIcon() {
  return (
    <svg width="42" height="42" viewBox="0 0 20 20" fill="none">
      <path
        d="M10 2c1 3 4 4.5 4 8a4 4 0 0 1-8 0c0-1 .3-1.8.8-2.5.3.9 1 1.3 1.5 1 .5-2.3-1-3.5-1-5.5C7.9 3.6 8.9 2.6 10 2Z"
        stroke="#fc4c02"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ScaleIcon() {
  return (
    <svg width="42" height="42" viewBox="0 0 20 20" fill="none">
      <path
        d="M10 3v2M6 5h8l1.5 8a2 2 0 0 1-2 2.3H6.5A2 2 0 0 1 4.5 13L6 5Z"
        stroke="#a3e635"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
