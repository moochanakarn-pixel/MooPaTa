// Text content for the Satori-rendered share/download card images
// (src/app/api/share/*/route.tsx). Kept separate from messages/th.json +
// messages/en.json (the app UI's own next-intl catalog) because these
// routes are plain Route Handlers, not part of the React tree next-intl's
// provider wraps, and the two have nothing to do with each other: someone
// can browse the app in Thai and still download an English-language card
// (or vice versa) — see ShareLang below.
export type ShareLang = "th" | "en";

function isShareLang(v: string | null): v is ShareLang {
  return v === "th" || v === "en";
}

// Reads `?lang=` off any share route's query string, defaulting to
// `fallback` (normally the viewer's current app locale, passed in by the
// caller) when missing or invalid — so a plain right-click "save image"
// with no query string still matches whatever language the button that
// generated the link was showing.
export function parseShareLang(searchParams: URLSearchParams, fallback: ShareLang = "th"): ShareLang {
  const raw = searchParams.get("lang");
  return isShareLang(raw) ? raw : fallback;
}

const dict = {
  th: {
    prBadge: (name: string, weightKg: number) => `PR ${name} ${weightKg} กก.`,
    longestDistanceBadge: "ระยะทางไกลที่สุด",
    fastestPaceBadge: "เพซเร็วที่สุด",
    fastestSpeedBadge: "ความเร็วสูงสุด",
    timeLabel: "เวลา",
    avgPaceLabel: "เพซเฉลี่ย",
    avgSpeedLabel: "ความเร็วเฉลี่ย",
    maxPaceLabel: "เพซสูงสุด",
    maxSpeedLabel: "ความเร็วสูงสุด",
    elevationLabel: "ไต่ระดับ",
    avgHrLabel: "หัวใจเฉลี่ย",
    maxHrLabel: "หัวใจสูงสุด",
    avgCadenceLabel: "เคเดนซ์เฉลี่ย",
    caloriesLabel: "แคลอรี่",
    hoursUnit: "ชม.",
    minutesUnit: "นาที",

    weekSummaryBadge: "สรุปสัปดาห์นี้",
    monthSummaryBadge: "สรุปเดือนนี้",
    longestPrefix: (name: string) => `ไกลที่สุด: ${name}`,
    activitiesLabel: "กิจกรรม",
    totalTimeLabel: "เวลารวม",
    totalElevationLabel: "ไต่ระดับรวม",
    timesSuffix: (n: number) => `${n} ครั้ง`,

    monthlyNutritionBadge: "สรุปโภชนาการเดือนนี้",
    avgKcalPerDaySuffix: "kcal/วัน เฉลี่ย",
    foodLoggedLabel: "บันทึกอาหารแล้ว",
    daysOfLabel: (logged: number, total: number) => `${logged}/${total} วัน`,
    avgMacroPerDayLabel: "แมโครเฉลี่ย/วัน",
    proteinLabel: "โปรตีน",
    carbLabel: "คาร์บ",
    fatLabel: "ไขมัน",
    gramsValue: (n: number) => `${n} ก.`,
    avgWaterPerDayLabel: "น้ำดื่มเฉลี่ย/วัน",
    litersValue: (n: string) => `${n} ลิตร`,
    weightChangeLabel: "น้ำหนักเปลี่ยนแปลง",
    kgValue: (n: string) => `${n} กก.`,
    noDataDash: "—",

    greeting: (name: string) => `สวัสดี, ${name}`,
    defaultName: "นักวิ่ง",
    dailySummaryBadge: "สรุปผลประจำวัน",
    todayPrefix: "วันนี้ · ",
    fromTargetKcal: (target: string) => `จากเป้า ${target} kcal`,
    todayCaloriesLabel: "แคลอรี่วันนี้",
    remainingKcal: (n: string) => `เหลืออีก ${n} kcal`,
    overTargetKcal: (n: string) => `เกินเป้า ${n} kcal`,
    macroTitle: "แมโคร",
    todayWaterLabel: "น้ำดื่มวันนี้",
    litersOfTarget: (value: string, target: string) => `${value} ลิตร / ${target} ลิตร`,
    exerciseTitle: "ออกกำลังกาย",
    monthlyGoalTitle: "เป้าหมายระยะทางเดือนนี้",
    consistencyTitle: "ความสม่ำเสมอ 7 วันล่าสุด",
    streakDays: (n: number) => `${n} วันติดต่อกัน`,
    foodStreakLabel: "สตรีคบันทึกอาหาร",
    latestWeightLabel: "น้ำหนักล่าสุด",
    weightDeltaFromPrev: (signed: string) => `${signed} จากครั้งก่อน`,

    // "foodlist" field on the daily-summary card — the itemized per-meal
    // food log (what was actually eaten, not just the aggregate macro
    // totals the "macro" block already shows), added so someone can send a
    // coach a single image of the whole day's eating instead of a
    // screenshot of the diary page itself (which carries edit buttons/
    // input fields not meant to be shared). Meal labels are their own copy
    // here rather than reusing src/lib/food.ts's MEAL_TYPE_LABEL, which is
    // Thai-only — same reasoning as the angle labels on the before-after
    // card above. Each item's own p/c/f (see the route's foodlist block) is
    // built as styled JSX directly rather than through an i18n string
    // function like the rest of this file — the "p"/"c"/"f" suffixes are
    // literal, untranslated letters (same convention the app itself uses
    // for a food log row's macro line), and the colored dots need real
    // elements, not something a plain template-string formatter can hold.
    foodListTitle: "รายการอาหารวันนี้",
    mealBreakfastLabel: "มื้อเช้า",
    mealLunchLabel: "มื้อกลางวัน",
    mealDinnerLabel: "มื้อเย็น",
    mealSnackLabel: "ของว่าง",
    mealUnspecifiedLabel: "ไม่ระบุมื้อ",
    // Same "truncate visibly, never silently" convention as the activity
    // card's listTruncatedNote above.
    foodListTruncatedNote: (n: number) => `+ อีก ${n} รายการไม่แสดงในรูปนี้`,

    // ?style=list on the single-activity card (src/app/api/share/[id]) —
    // the full exercise/set breakdown, not the grid/hero cards' summary
    // numbers. setLine mirrors activity/[id]/page.tsx's own inline
    // "{reps} ครั้ง × {weightKg} กก. (RPE {rpe})" formatting, so the card
    // reads the same as the page it was captured from — combined into one
    // string (rather than a separate label span + detail span, which this
    // used to be) because a session with many sets renders one Satori text
    // node per span, and that per-node cost is what made list-style renders
    // for a realistic multi-exercise session take tens of seconds (see the
    // perf comment above `EXERCISE_TITLE_HEIGHT` in the route) — halving
    // the text nodes per set directly cuts that cost.
    exercisesListTitle: "ท่าออกกำลังกาย",
    setLine: (n: number, reps: number, weightKg: number | null, rpe: number | null) =>
      `เซ็ท ${n}: ${reps} ครั้ง${weightKg !== null ? ` × ${weightKg} กก.` : ""}${rpe !== null ? ` (RPE ${rpe})` : ""}`,
    // Used instead of setLine when every set in the exercise has the same
    // rep count (straight sets, the common case) — the reps move up into
    // exerciseNameWithReps once instead of repeating "12 ครั้ง" on every
    // line, which is what made a 4-set exercise print 4 near-identical
    // lines. Pyramid/drop sets (where reps actually vary set-to-set) keep
    // using setLine as before, so real variation is never hidden.
    exerciseNameWithReps: (name: string, reps: number) => `${name} (${reps} ครั้ง)`,
    setLineNoReps: (n: number, weightKg: number | null, rpe: number | null) => {
      const parts: string[] = [];
      if (weightKg !== null) parts.push(`${weightKg} กก.`);
      if (rpe !== null) parts.push(`(RPE ${rpe})`);
      return `เซ็ท ${n}${parts.length > 0 ? `: ${parts.join(" ")}` : ""}`;
    },
    noExercisesText: "ยังไม่มีท่าออกกำลังกายบันทึกไว้",
    // Shown when MAX_LIST_SETS truncated the exercise list (see the perf
    // comment in the route) — always says so rather than silently dropping
    // the rest, matching this project's "truncate visibly, never silently"
    // convention (e.g. Activity.notes' 500-char cutoff).
    listTruncatedNote: (n: number) => `+ อีก ${n} เซ็ทไม่แสดงในรูปนี้ (เซสชันยาวเกินไป)`,

    // api/share/recap — a "Wrapped"-style highlight card (month or year),
    // distinct from period's plain totals: this one leads with achievements
    // (a PR hit, the sport trained most) rather than just summing numbers.
    recapBadge: "🎉 Recap",
    totalDistanceLabel: "ระยะทางรวม",
    totalVolumeLabel: "น้ำหนักที่ยกได้รวม",
    newPrHighlightLabel: "PR ใหม่ในช่วงนี้",
    favoriteTypeLabel: "กีฬาที่ทำบ่อยที่สุด",
    recapEmptyText: "ยังไม่มีข้อมูลในช่วงนี้ — เริ่มบันทึกกิจกรรมหรืออาหารได้เลย!",

    // api/share/period — same "don't show a meaningless 0.00 km hero"
    // problem the recap card above already guards against, found while
    // fixing that one (a zero-activity week/month otherwise showed a big
    // "0.00 กม." hero next to a "-"/"-" pace/elevation row).
    periodEmptyText: "ยังไม่มีกิจกรรมในช่วงนี้ — เริ่มบันทึกกิจกรรมได้เลย!",

    // api/share/nutrition — same fix, its own text since this card is food/
    // water/weight, never activities.
    nutritionEmptyText: "ยังไม่มีข้อมูลในช่วงนี้ — เริ่มบันทึกอาหาร น้ำ หรือน้ำหนักได้เลย!",

    // api/share/before-after — the progress-photos card's in-app before/
    // after comparison (ProgressPhotosCard), downloadable as its own image
    // for the first time. Angle labels here are their own copy rather than
    // reusing src/lib/progress-photo-types.ts's PHOTO_ANGLE_LABEL, which is
    // Thai-only (never routed through next-intl) — this route needs a real
    // English string for ?lang=en.
    beforeAfterBadge: "เปรียบเทียบก่อน-หลัง",
    beforeLabel: "ก่อน",
    afterLabel: "หลัง",
    daysApartLabel: (days: number) => `ห่างกัน ${days} วัน`,
    angleFrontLabel: "ด้านหน้า",
    angleSideLabel: "ด้านข้าง",
    angleBackLabel: "ด้านหลัง",
    beforeAfterEmptyText: "ยังไม่มีรูปพอสำหรับเปรียบเทียบมุมนี้ — ต้องมีอย่างน้อย 2 รูป",
  },
  en: {
    prBadge: (name: string, weightKg: number) => `PR ${name} ${weightKg} kg`,
    longestDistanceBadge: "Longest distance",
    fastestPaceBadge: "Fastest pace",
    fastestSpeedBadge: "Fastest speed",
    timeLabel: "Time",
    avgPaceLabel: "Avg pace",
    avgSpeedLabel: "Avg speed",
    maxPaceLabel: "Max pace",
    maxSpeedLabel: "Max speed",
    elevationLabel: "Elevation",
    avgHrLabel: "Avg HR",
    maxHrLabel: "Max HR",
    avgCadenceLabel: "Avg cadence",
    caloriesLabel: "Calories",
    hoursUnit: "hr",
    minutesUnit: "min",

    weekSummaryBadge: "This week's summary",
    monthSummaryBadge: "This month's summary",
    longestPrefix: (name: string) => `Longest: ${name}`,
    activitiesLabel: "Activities",
    totalTimeLabel: "Total time",
    totalElevationLabel: "Total elevation",
    timesSuffix: (n: number) => `${n}x`,

    monthlyNutritionBadge: "This month's nutrition summary",
    avgKcalPerDaySuffix: "kcal/day avg",
    foodLoggedLabel: "Food logged",
    daysOfLabel: (logged: number, total: number) => `${logged}/${total} days`,
    avgMacroPerDayLabel: "Avg macros/day",
    proteinLabel: "Protein",
    carbLabel: "Carb",
    fatLabel: "Fat",
    gramsValue: (n: number) => `${n} g`,
    avgWaterPerDayLabel: "Avg water/day",
    litersValue: (n: string) => `${n} L`,
    weightChangeLabel: "Weight change",
    kgValue: (n: string) => `${n} kg`,
    noDataDash: "—",

    greeting: (name: string) => `Hi, ${name}`,
    defaultName: "Runner",
    dailySummaryBadge: "Daily summary",
    todayPrefix: "Today · ",
    fromTargetKcal: (target: string) => `of ${target} kcal target`,
    todayCaloriesLabel: "Today's calories",
    remainingKcal: (n: string) => `${n} kcal left`,
    overTargetKcal: (n: string) => `${n} kcal over`,
    macroTitle: "Macros",
    todayWaterLabel: "Today's water",
    litersOfTarget: (value: string, target: string) => `${value} L / ${target} L`,
    exerciseTitle: "Exercise",
    monthlyGoalTitle: "This month's distance goal",
    consistencyTitle: "Last 7 days consistency",
    streakDays: (n: number) => `${n} day streak`,
    foodStreakLabel: "Food logging streak",
    latestWeightLabel: "Latest weight",
    weightDeltaFromPrev: (signed: string) => `${signed} from last`,

    foodListTitle: "Today's food",
    mealBreakfastLabel: "Breakfast",
    mealLunchLabel: "Lunch",
    mealDinnerLabel: "Dinner",
    mealSnackLabel: "Snack",
    mealUnspecifiedLabel: "Unspecified meal",
    foodListTruncatedNote: (n: number) => `+ ${n} more items not shown`,

    exercisesListTitle: "Exercises",
    setLine: (n: number, reps: number, weightKg: number | null, rpe: number | null) =>
      `Set ${n}: ${reps} reps${weightKg !== null ? ` × ${weightKg} kg` : ""}${rpe !== null ? ` (RPE ${rpe})` : ""}`,
    exerciseNameWithReps: (name: string, reps: number) => `${name} (${reps} reps)`,
    setLineNoReps: (n: number, weightKg: number | null, rpe: number | null) => {
      const parts: string[] = [];
      if (weightKg !== null) parts.push(`${weightKg} kg`);
      if (rpe !== null) parts.push(`(RPE ${rpe})`);
      return `Set ${n}${parts.length > 0 ? `: ${parts.join(" ")}` : ""}`;
    },
    noExercisesText: "No exercises logged",
    listTruncatedNote: (n: number) => `+ ${n} more sets not shown (session too long for one image)`,

    recapBadge: "🎉 Recap",
    totalDistanceLabel: "Total distance",
    totalVolumeLabel: "Total weight lifted",
    newPrHighlightLabel: "New PR this period",
    favoriteTypeLabel: "Most frequent activity",
    recapEmptyText: "No data yet this period — go log an activity or a meal!",

    periodEmptyText: "No activities logged this period — go log one!",

    nutritionEmptyText: "No data yet this period — go log some food, water, or a weigh-in!",

    beforeAfterBadge: "Before & After",
    beforeLabel: "Before",
    afterLabel: "After",
    daysApartLabel: (days: number) => `${days} days apart`,
    angleFrontLabel: "Front",
    angleSideLabel: "Side",
    angleBackLabel: "Back",
    beforeAfterEmptyText: "Not enough photos to compare yet for this angle — need at least 2",
  },
};

export function shareT(lang: ShareLang): (typeof dict)["th"] {
  return dict[lang];
}
