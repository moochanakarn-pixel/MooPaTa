"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { activityColor } from "@/lib/activity-colors";
import {
  activitySpeedValue,
  activityTypeLabel,
  formatActivityDate,
  formatDistanceKm,
  formatDuration,
  formatElevationM,
  type UnitSystem,
} from "@/lib/format";
import { ActivityIcon } from "./activity-icon";

export interface ActivityRow {
  id: string;
  type: string;
  name: string | null;
  startedAtMs: number;
  distanceMeters: number | null;
  durationSec: number;
  avgSpeedMs: number | null;
  elevationGainM: number | null;
  avgHeartRate: number | null;
}

type SortKey = "date" | "distance" | "duration" | "pace" | "elevation" | "hr";

function sortValue(a: ActivityRow, key: SortKey): number {
  switch (key) {
    case "date":
      return a.startedAtMs;
    case "distance":
      return a.distanceMeters ?? 0;
    case "duration":
      return a.durationSec;
    case "pace":
      return a.avgSpeedMs ?? 0;
    case "elevation":
      return a.elevationGainM ?? 0;
    case "hr":
      return a.avgHeartRate ?? 0;
  }
}

// How many cards show by default before "show more" — found via a live
// audit that an active account's homepage (all 50 fetched rows rendered as
// cards, no limit at all) scrolled to ~7.7 phone-screens tall, nearly all
// of it this list, burying the collapsible stats section below it. Table
// view is left unlimited (its own comment already explains why: it exists
// specifically for eyeballing a trend across many days at once — capping
// it would defeat that purpose, and its rows are compact enough that even
// 50 of them aren't the same kind of scroll-wall cards are).
const DEFAULT_VISIBLE_CARDS = 8;

// Toggles between the original card list (best for scanning/tapping on
// mobile) and a sortable comparison table (best for eyeballing a trend
// across many days/activities at once) — same underlying rows either way.
export function ActivityListView({ activities, unit }: { activities: ActivityRow[]; unit: UnitSystem }) {
  const t = useTranslations("dashboard.activityList");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showAllCards, setShowAllCards] = useState(false);

  // elevationGainM only ever exists on legacy provider:STRAVA activities
  // (Strava sync is fully removed — nothing writes this field anymore, not
  // the manual log form nor the AI-import parser) so for most users this
  // column is permanently "-" all the way down. Hide it entirely once
  // there's nothing real to show, instead of a column of dashes.
  const hasElevationData = activities.some((a) => a.elevationGainM !== null);
  const sortKeys = (["date", "distance", "duration", "pace", "elevation", "hr"] as SortKey[]).filter(
    (key) => key !== "elevation" || hasElevationData
  );

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  const sorted =
    view === "table"
      ? [...activities].sort((a, b) => (sortValue(a, sortKey) - sortValue(b, sortKey)) * (sortDir === "asc" ? 1 : -1))
      : activities;

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <div className="inline-flex rounded-lg border border-neutral-800 bg-neutral-900/60 p-0.5 text-xs">
          <button
            onClick={() => setView("cards")}
            className={`rounded-md px-2.5 py-1 transition ${view === "cards" ? "bg-neutral-800 text-neutral-100" : "text-neutral-500 hover:text-neutral-300"}`}
          >
            {t("cards")}
          </button>
          <button
            onClick={() => setView("table")}
            className={`rounded-md px-2.5 py-1 transition ${view === "table" ? "bg-neutral-800 text-neutral-100" : "text-neutral-500 hover:text-neutral-300"}`}
          >
            {t("table")}
          </button>
        </div>
      </div>

      {view === "cards" ? (
        <ul className="space-y-2">
          {(showAllCards ? activities : activities.slice(0, DEFAULT_VISIBLE_CARDS)).map((a) => {
            const color = activityColor(a.type);
            return (
              <li key={a.id}>
                <Link
                  href={`/dashboard/activity/${a.id}`}
                  className="flex items-center gap-4 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-4 transition hover:border-neutral-700 hover:bg-neutral-900/70 hover:shadow-lg hover:shadow-black/20"
                >
                  <div className={`flex h-10 w-10 flex-none items-center justify-center rounded-xl ${color.bg} ${color.text}`}>
                    <ActivityIcon type={a.type} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{a.name ?? activityTypeLabel(a.type)}</p>
                    <p className="text-sm text-neutral-500">
                      {activityTypeLabel(a.type)} · {formatActivityDate(new Date(a.startedAtMs))}
                    </p>
                  </div>
                  <div className="flex-none text-right text-sm">
                    <p className="font-medium text-neutral-200">{formatDistanceKm(a.distanceMeters, unit)}</p>
                    <p className="text-neutral-500">{formatDuration(a.durationSec)}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      {view === "cards" && activities.length > DEFAULT_VISIBLE_CARDS && (
        <button
          onClick={() => setShowAllCards((v) => !v)}
          className="mt-3 w-full rounded-xl border border-neutral-800 py-2.5 text-center text-sm text-neutral-400 transition hover:border-neutral-700 hover:text-neutral-200"
        >
          {showAllCards ? t("showFewer") : t("showMore", { count: activities.length - DEFAULT_VISIBLE_CARDS })}
        </button>
      )}
      {view === "table" && (
        <div className="overflow-x-auto rounded-2xl border border-neutral-800/80 bg-neutral-900/40">
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b border-neutral-800/80 text-xs text-neutral-500">
                <th className="px-4 py-3 text-left font-medium">{t("activity")}</th>
                {sortKeys.map((key) => (
                  <th key={key} className="px-4 py-3 text-right font-medium">
                    <button
                      onClick={() => toggleSort(key)}
                      className="inline-flex items-center gap-1 transition hover:text-neutral-300"
                    >
                      {t(`sort.${key}`)}
                      {sortKey === key && <span>{sortDir === "asc" ? "↑" : "↓"}</span>}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => {
                const color = activityColor(a.type);
                return (
                  <tr key={a.id} className="border-b border-neutral-800/40 transition last:border-0 hover:bg-neutral-800/30">
                    <td className="px-4 py-3">
                      <Link href={`/dashboard/activity/${a.id}`} className="flex items-center gap-2.5">
                        <div className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg ${color.bg} ${color.text}`}>
                          <ActivityIcon type={a.type} className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-neutral-200">{a.name ?? activityTypeLabel(a.type)}</p>
                          <p className="text-xs text-neutral-500">{activityTypeLabel(a.type)}</p>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-neutral-400">
                      {formatActivityDate(new Date(a.startedAtMs))}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatDistanceKm(a.distanceMeters, unit)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatDuration(a.durationSec)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{activitySpeedValue(a.type, a.avgSpeedMs, unit)}</td>
                    {hasElevationData && (
                      <td className="px-4 py-3 text-right tabular-nums">
                        {a.elevationGainM ? formatElevationM(a.elevationGainM, unit) : "-"}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right tabular-nums">
                      {a.avgHeartRate ? `${Math.round(a.avgHeartRate)} bpm` : "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
