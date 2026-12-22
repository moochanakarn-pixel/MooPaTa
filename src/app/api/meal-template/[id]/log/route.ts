import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
import { parseBackfillLoggedAt } from "@/lib/streak";

const MEAL_TYPES = ["BREAKFAST", "LUNCH", "DINNER", "SNACK"];

// Logs every item in a saved template at once — one FoodLog row per item,
// same loggedAt/mealType for all of them. Mirrors /api/food/log/[id]/repeat
// in spirit (point at the existing Food row, don't copy its macros), just
// fanned out over several items in one request instead of one.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const template = await db.mealTemplate.findUnique({
    where: { id: params.id },
    include: { items: true },
  });
  if (!template || template.userId !== userId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (template.items.length === 0) {
    return NextResponse.json({ error: "empty_template" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const mealType = body.mealType && MEAL_TYPES.includes(body.mealType) ? body.mealType : null;
  const loggedAt = parseBackfillLoggedAt(body.loggedAt);
  if (loggedAt === null) {
    return NextResponse.json({ error: "invalid_logged_at" }, { status: 400 });
  }
  // A single shared timestamp for every item in the template (rather than
  // each createMany row defaulting to its own now()) so they read back as
  // "one meal," not several logged microseconds apart.
  const sharedLoggedAt = loggedAt ?? new Date();

  // Groups the logged rows under the template's own name in the diary —
  // the exact same multi-component-dish situation groupLogEntriesByLabel
  // (src/lib/food.ts) was built for the photo-scan import, just arriving
  // via a different path. Only when there's actually >1 item to group
  // (mirrors the same rule PhotoMealPanel follows — a 1-item template has
  // nothing to collapse with, and FoodLog.groupLabel's own schema comment
  // only promises this for the photo-scan case because this path was
  // missed when that feature was first built).
  const groupLabel = template.items.length > 1 ? template.name : null;

  await db.foodLog.createMany({
    data: template.items.map((item) => ({
      userId,
      foodId: item.foodId,
      grams: item.grams,
      mealType,
      loggedAt: sharedLoggedAt,
      groupLabel,
    })),
  });

  return NextResponse.json({ ok: true, count: template.items.length });
}
