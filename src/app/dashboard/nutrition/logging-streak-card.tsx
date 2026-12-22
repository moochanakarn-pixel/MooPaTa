import { useTranslations } from "next-intl";

export interface StreakWeekDay {
  dayOfMonth: number;
  isToday: boolean;
  logged: boolean;
}

export function LoggingStreakCard({
  currentStreak,
  longestFoodStreak,
  longestWeightStreak,
  weekDays,
}: {
  currentStreak: number;
  longestFoodStreak: number;
  longestWeightStreak: number;
  weekDays: StreakWeekDay[];
}) {
  const t = useTranslations("nutrition.loggingStreakCard");
  const weekdayLabels = t.raw("weekdayLabels") as string[];
  return (
    <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
      <h2 className="mb-3 font-medium">{t("title")}</h2>

      <p className="mb-1 text-xs text-neutral-500">{t("currentFoodStreakLabel")}</p>
      <p className="mb-4 flex items-baseline gap-2 text-2xl font-extrabold">
        <span>🔥</span>
        <span className="bg-gradient-to-br from-orange-400 to-amber-400 bg-clip-text tabular-nums text-transparent">{currentStreak}</span>{" "}
        <span className="text-sm font-normal text-neutral-500">{t("days")}</span>
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="font-semibold text-neutral-200">{t("daysCount", { count: longestFoodStreak })}</p>
          <p className="text-xs text-neutral-500">{t("longestFoodStreak")}</p>
        </div>
        <div>
          <p className="font-semibold text-neutral-200">{t("daysCount", { count: longestWeightStreak })}</p>
          <p className="text-xs text-neutral-500">{t("longestWeightStreak")}</p>
        </div>
      </div>

      <div className="flex justify-between border-t border-neutral-800 pt-4">
        {weekDays.map((d, i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <span className={`text-[10px] ${d.isToday ? "text-lime-400" : "text-neutral-600"}`}>{weekdayLabels[i]}</span>
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${
                d.logged
                  ? "bg-lime-500/20 text-lime-400"
                  : d.isToday
                    ? "border border-lime-500/50 text-lime-400"
                    : "text-neutral-500"
              }`}
            >
              {d.dayOfMonth}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
