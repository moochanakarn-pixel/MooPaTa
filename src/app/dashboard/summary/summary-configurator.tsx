"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

interface FieldOption {
  id: string;
  enabled: boolean;
}

// Order/ids only — the display label is looked up live from FIELD_LABEL_KEY
// + t() at render time (see the component below) so it re-translates
// immediately on a locale switch instead of freezing whatever language was
// active when the field list was first built.
const DEFAULT_FIELD_IDS = ["cal", "macro", "foodlist", "water", "exercise", "goal", "streak", "heatmap", "weight"];
const FIELD_LABEL_KEY: Record<string, string> = {
  cal: "fieldCal",
  macro: "fieldMacro",
  foodlist: "fieldFoodlist",
  water: "fieldWater",
  exercise: "fieldExercise",
  goal: "fieldGoal",
  streak: "fieldStreak",
  heatmap: "fieldHeatmap",
  weight: "fieldWeight",
};
const DEFAULT_FIELDS: FieldOption[] = DEFAULT_FIELD_IDS.map((id) => ({ id, enabled: true }));

// Remembers which fields are on/off and their order across visits — these
// are the settings someone tends to land on once and reuse every day,
// unlike date (always want "today" by default) or language (deliberately
// never persisted, per the share-card ?lang= convention — see CLAUDE.md's
// "### 4. Share cards"). Per-device only (`localStorage`, not the DB) since
// it's a personal convenience, not something that needs to follow the
// account across devices. Used to also remember the background choice, but
// the card is always transparent now (see the module below) so there's
// nothing left to store for that.
const STORAGE_KEY = "moopata_summary_config_v1";
interface StoredConfig {
  fieldOrder: string[];
  fieldEnabled: Record<string, boolean>;
}

// Merges saved field order/enabled state onto the *current* DEFAULT_FIELD_IDS
// definitions — drops any stored id that no longer exists (a field removed
// since), and appends any field that exists now but wasn't in the older
// saved list (a field added since) at the end with its default enabled
// state, so neither kind of drift can silently hide/orphan a field.
function applyStoredFields(stored: StoredConfig): FieldOption[] {
  const known = new Set(DEFAULT_FIELD_IDS);
  const seen = new Set<string>();
  const ordered: FieldOption[] = [];
  for (const id of stored.fieldOrder) {
    if (!known.has(id)) continue;
    ordered.push({ id, enabled: stored.fieldEnabled[id] ?? true });
    seen.add(id);
  }
  for (const id of DEFAULT_FIELD_IDS) {
    if (!seen.has(id)) ordered.push({ id, enabled: true });
  }
  return ordered;
}

const INPUT_CLASS =
  "w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:ring-1 focus:ring-neutral-600";

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function yesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const LANG_OPTIONS = [
  { value: "th", label: "ไทย" },
  { value: "en", label: "English" },
] as const;
type Lang = (typeof LANG_OPTIONS)[number]["value"];

export function SummaryConfigurator({ defaultLang = "th" }: { defaultLang?: Lang }) {
  const t = useTranslations("summary");
  const tc = useTranslations("common");
  const ts = useTranslations("activityDetail.share");
  const [dateMode, setDateMode] = useState<"today" | "yesterday" | "custom">("today");
  const [customDate, setCustomDate] = useState(todayKey());
  const [fields, setFields] = useState<FieldOption[]>(DEFAULT_FIELDS);
  const [lang, setLang] = useState<Lang>(defaultLang);
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [canWebShare, setCanWebShare] = useState(false);

  useEffect(() => {
    setCanWebShare(typeof navigator !== "undefined" && "share" in navigator && "canShare" in navigator);
  }, []);

  const date = dateMode === "today" ? todayKey() : dateMode === "yesterday" ? yesterdayKey() : customDate;

  const href = useMemo(() => {
    const enabled = fields.filter((f) => f.enabled).map((f) => f.id);
    // Always transparent now (see the module comment above) — no longer a
    // user choice.
    const params = new URLSearchParams({ date, fields: enabled.join(","), lang, bg: "transparent" });
    return `/api/share/daily-summary?${params.toString()}`;
  }, [date, fields, lang]);

  // Same reasoning as ShareActivityButton/QuickDownloadSheet's own version
  // of this — a plain `<a href download>` gives no feedback while this
  // route does real Satori/next-og rendering, so a click used to just go
  // silent for however long that took, and a second click while still
  // waiting fired a second independent request (two files saved once both
  // finally finished). Fetching it ourselves gives a real in-flight state
  // to disable the button on.
  function saveBlob(blob: Blob, filename: string) {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
  }

  async function fetchImage(): Promise<{ blob: Blob; filename: string }> {
    const res = await fetch(href);
    if (!res.ok) throw new Error(`share card request failed: ${res.status}`);
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? "moopata-summary.png";
    return { blob, filename };
  }

  async function handleDownload() {
    if (downloading || sharing) return;
    setDownloading(true);
    setDownloadFailed(false);
    try {
      const { blob, filename } = await fetchImage();
      saveBlob(blob, filename);
    } catch (err) {
      console.error("Share card download failed", err);
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }

  // Same Web Share API pattern as ShareActivityButton/QuickDownloadSheet.
  async function handleShare() {
    if (downloading || sharing) return;
    setSharing(true);
    setDownloadFailed(false);
    try {
      const { blob, filename } = await fetchImage();
      const file = new File([blob], filename, { type: blob.type || "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        saveBlob(blob, filename);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      console.error("Web Share failed", err);
      setDownloadFailed(true);
    } finally {
      setSharing(false);
    }
  }

  // Re-rendering the card (a real Satori/next-og image generation, not
  // free) on every single toggle click or drag-over event would mean
  // several regenerations per second while someone's still deciding what
  // to include — debounce so it only fires once they've paused.
  const [previewHref, setPreviewHref] = useState(href);
  const [previewLoading, setPreviewLoading] = useState(true);
  useEffect(() => {
    // Without this guard, the debounce timer below still fires once on
    // mount (href already equals the initial previewHref) and resets
    // previewLoading to true — but since the <img>'s src/key isn't
    // actually changing, the browser never re-fires `onLoad` to clear it,
    // leaving the "กำลังโหลดตัวอย่าง..." overlay stuck forever over an
    // image that already finished loading underneath it.
    if (href === previewHref) return;
    const t = setTimeout(() => {
      setPreviewLoading(true);
      setPreviewHref(href);
    }, 400);
    return () => clearTimeout(t);
  }, [href, previewHref]);

  function toggle(id: string) {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f)));
  }

  function reorder(from: number, to: number) {
    if (from === to) return;
    setFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  // Reads localStorage only after mount (never in the initial useState, and
  // never during SSR) — `window`/`localStorage` don't exist on the server,
  // and reading them in a lazy useState initializer would run during SSR
  // too and crash the render. The one-render flash from default → saved
  // config right after mount is an acceptable tradeoff for that safety.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const stored = JSON.parse(raw) as StoredConfig;
      setFields(applyStoredFields(stored));
    } catch {
      // Private browsing, blocked storage, or corrupt JSON — just keep the
      // defaults already showing; this is a convenience, not a requirement.
    }
  }, []);

  useEffect(() => {
    try {
      const stored: StoredConfig = {
        fieldOrder: fields.map((f) => f.id),
        fieldEnabled: Object.fromEntries(fields.map((f) => [f.id, f.enabled])),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Same as above — best-effort only, never worth surfacing an error for.
    }
  }, [fields]);

  const anyEnabled = fields.some((f) => f.enabled);

  return (
    <div>
      <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
        <h2 className="mb-3 font-medium">{t("dateTitle")}</h2>
        <div className="flex gap-2 rounded-xl bg-neutral-900 p-1">
          {(
            [
              ["today", t("dateToday")],
              ["yesterday", t("dateYesterday")],
              ["custom", t("dateCustom")],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => setDateMode(mode)}
              className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition ${
                dateMode === mode ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {dateMode === "custom" && (
          <input
            type="date"
            value={customDate}
            max={todayKey()}
            onChange={(e) => setCustomDate(e.target.value)}
            className={`${INPUT_CLASS} mt-3`}
          />
        )}
      </div>

      <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
        <h2 className="mb-3 font-medium">{tc("language")}</h2>
        <div className="flex gap-2 rounded-xl bg-neutral-900 p-1">
          {LANG_OPTIONS.map((o) => (
            <button
              key={o.value}
              onClick={() => setLang(o.value)}
              className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition ${
                lang === o.value ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
        <h2 className="mb-1 font-medium">{t("fieldsTitle")}</h2>
        <p className="mb-3 text-xs text-neutral-500">{t("fieldsHint")}</p>
        <ul className="space-y-2">
          {fields.map((f, i) => {
            const label = t(FIELD_LABEL_KEY[f.id]);
            return (
            <li
              key={f.id}
              className={`flex items-center gap-3 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2.5 transition ${
                f.enabled ? "" : "opacity-40"
              }`}
            >
              {/* Up/down buttons instead of HTML5 drag-and-drop — native
                  `draggable` only fires from mouse events, which don't exist
                  on a touchscreen at all (no mobile browser maps a finger
                  drag to dragstart/dragover/drop), so the old grab-handle
                  silently did nothing on the phones this app is actually
                  used on. Confirmed by replaying a real touch-drag gesture
                  via CDP against the old implementation: order never
                  changed. Buttons work identically with a mouse, a finger,
                  or a screen reader's activate gesture.

                  A 2x2 grid, not a single stacked column: the left column
                  jumps straight to the top/bottom (solves moving an item far
                  in a 9-item list taking many taps with step-only arrows),
                  the right column is the original single-step up/down. Each
                  button is sized ~32px (up from the original ~24x28px) —
                  still short of the textbook 44px minimum touch target, but
                  a real improvement within what a 9-row list on a narrow
                  phone screen can afford without the row height ballooning;
                  a mis-tap on a disabled-at-the-boundary button is also
                  harmless (it's a no-op, not a destructive action), so this
                  doesn't need to hit that bar as strictly as, say, a delete
                  button would. */}
              <div className="grid flex-none grid-flow-col grid-rows-2 gap-1">
                <button
                  type="button"
                  aria-label={t("moveToTopAriaLabel", { label })}
                  disabled={i === 0}
                  onClick={() => reorder(i, 0)}
                  className="flex h-8 w-8 items-center justify-center rounded border border-neutral-700 text-neutral-400 transition hover:border-neutral-600 hover:text-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-neutral-700 disabled:hover:text-neutral-400"
                >
                  <svg viewBox="0 0 12 9" fill="none" className="h-3 w-3.5">
                    <path d="M1 4 6 1l5 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M1 8 6 5l5 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label={t("moveUpAriaLabel", { label })}
                  disabled={i === 0}
                  onClick={() => reorder(i, i - 1)}
                  className="flex h-8 w-8 items-center justify-center rounded border border-neutral-700 text-neutral-400 transition hover:border-neutral-600 hover:text-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-neutral-700 disabled:hover:text-neutral-400"
                >
                  <svg viewBox="0 0 12 8" fill="none" className="h-3 w-3.5">
                    <path d="M1 7 6 1l5 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label={t("moveToBottomAriaLabel", { label })}
                  disabled={i === fields.length - 1}
                  onClick={() => reorder(i, fields.length - 1)}
                  className="flex h-8 w-8 items-center justify-center rounded border border-neutral-700 text-neutral-400 transition hover:border-neutral-600 hover:text-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-neutral-700 disabled:hover:text-neutral-400"
                >
                  <svg viewBox="0 0 12 9" fill="none" className="h-3 w-3.5">
                    <path d="M1 1 6 4l5-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M1 5 6 8l5-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label={t("moveDownAriaLabel", { label })}
                  disabled={i === fields.length - 1}
                  onClick={() => reorder(i, i + 1)}
                  className="flex h-8 w-8 items-center justify-center rounded border border-neutral-700 text-neutral-400 transition hover:border-neutral-600 hover:text-neutral-200 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-neutral-700 disabled:hover:text-neutral-400"
                >
                  <svg viewBox="0 0 12 8" fill="none" className="h-3 w-3.5">
                    <path d="M1 1 6 7l5-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
              <button
                role="switch"
                aria-checked={f.enabled}
                aria-label={t("toggleAriaLabel", { label })}
                onClick={() => toggle(f.id)}
                className={`relative h-5 w-9 flex-none rounded-full transition ${f.enabled ? "bg-[#fc4c02]" : "bg-neutral-700"}`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${f.enabled ? "left-4" : "left-0.5"}`}
                />
              </button>
              <span className="min-w-0 flex-1 text-sm text-neutral-200">{label}</span>
            </li>
            );
          })}
        </ul>
      </div>

      {anyEnabled && (
        <div className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
          <h2 className="mb-3 font-medium">{t("previewTitle")}</h2>
          {/* Checkerboard backdrop makes a transparent PNG's transparency
              actually visible in the preview, instead of it just looking
              identical to a solid-dark card — same pattern as the activity
              share card's own preview (share-activity-button.tsx). */}
          <div
            className="relative mx-auto aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-xl"
            style={{ backgroundImage: "repeating-conic-gradient(#3f3f46 0% 25%, #27272a 0% 50%)", backgroundSize: "16px 16px" }}
          >
            {previewLoading && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-neutral-500">
                {tc("loadingPreview")}
              </div>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={previewHref}
              src={previewHref}
              alt={t("previewAlt")}
              className={`h-full w-full object-cover transition-opacity ${previewLoading ? "opacity-0" : "opacity-100"}`}
              // The image tag is already in the server-rendered HTML, so the
              // browser can start (and finish, if cached) loading it before
              // React finishes hydrating and attaches onLoad — a `load`
              // event that fires before any listener exists is simply
              // missed, which left this stuck on the loading label
              // forever the first time this page render was tested. The ref
              // callback runs during commit and catches that already-done
              // case via `.complete`; onLoad still handles the normal case
              // where it hasn't finished yet by the time this attaches.
              ref={(el) => {
                if (el?.complete) setPreviewLoading(false);
              }}
              onLoad={() => setPreviewLoading(false)}
              onError={() => setPreviewLoading(false)}
            />
          </div>
        </div>
      )}

      {anyEnabled ? (
        <>
          <div className="flex gap-2">
            {canWebShare && (
              <button
                type="button"
                onClick={handleShare}
                disabled={downloading || sharing}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#fc4c02] px-4 py-3 text-sm font-medium text-strava-ink transition hover:bg-[#e04402] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sharing ? (
                  <>
                    <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4 animate-spin">
                      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.7" strokeOpacity="0.3" />
                      <path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    </svg>
                    {tc("generatingImage")}
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                      <path d="M10 3v9M6.5 6.5 10 3l3.5 3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 10v5.5A1.5 1.5 0 0 0 6.5 17h7a1.5 1.5 0 0 0 1.5-1.5V10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    </svg>
                    {tc("share")}
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading || sharing}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                canWebShare
                  ? "flex-none border border-neutral-700 text-neutral-300 hover:bg-neutral-800"
                  : "flex-1 bg-[#fc4c02] text-strava-ink hover:bg-[#e04402]"
              }`}
            >
              {downloading ? (
                <>
                  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4 animate-spin">
                    <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.7" strokeOpacity="0.3" />
                    <path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                  </svg>
                  {tc("generatingImage")}
                </>
              ) : (
                <>
                  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                    <path
                      d="M10 3v10m0 0-3.5-3.5M10 13l3.5-3.5"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path d="M4 15.5v.5A1.5 1.5 0 0 0 5.5 17.5h9a1.5 1.5 0 0 0 1.5-1.5v-.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                  </svg>
                  {canWebShare ? ts("downloadShort") : tc("downloadImage")}
                </>
              )}
            </button>
          </div>
          {downloadFailed && <p className="mt-2 text-center text-xs text-red-400">{tc("downloadFailed")}</p>}
        </>
      ) : (
        <p className="text-center text-sm text-neutral-500">{t("selectAtLeastOne")}</p>
      )}
    </div>
  );
}
