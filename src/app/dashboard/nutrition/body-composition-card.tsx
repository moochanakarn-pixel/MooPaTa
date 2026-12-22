"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { parseBodyCompositionText } from "@/lib/body-composition-import-parse";
import { BodyMetricTrendChart, type BodyMetricPoint } from "./body-composition-trend-chart";

export interface BodyCompositionEntry {
  id: string;
  loggedAtMs: number;
  weightKg: number;
  bodyFatPercent: number | null;
  skeletalMuscleMassKg: number | null;
  visceralFatLevel: number | null;
  inbodyReportedBmr: number | null;
}

const INPUT_CLASS =
  "w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:ring-1 focus:ring-neutral-600";

// A ready-made prompt for pasting an InBody photo into an external AI chat
// (Claude, ChatGPT — the same "attach a photo, ask it a question" people
// already do) — same zero-API-cost pattern as food's "นำเข้าจาก AI"
// (src/app/dashboard/food/import-meal-panel.tsx): MooPaTa never calls a
// vision/OCR API itself, it just tells the user how to ask one they
// already have access to, then parses the plain-text answer back
// (src/lib/body-composition-import-parse.ts). Asking for exactly 5 fixed
// "label: value" lines — rather than a table like the food prompt — is
// simpler here because one InBody scan always has the same handful of
// fields, no variable-length row list to align columns for.
const AI_PROMPT_TEMPLATE = `อ่านค่าจากรูปผลตรวจ InBody ที่แนบมาให้หน่อย แล้วตอบกลับมาแค่ 5 บรรทัดนี้เป๊ะๆ ไม่ต้องมีคำอธิบายอื่นแทรก (ถ้าค่าไหนไม่มีในรูปให้ใส่ "-" แทนตัวเลข):
น้ำหนัก: [ค่า]
% ไขมัน: [ค่า]
มวลกล้ามเนื้อโครงร่าง: [ค่า]
ไขมันในช่องท้อง: [ค่า]
BMR: [ค่า]

ตัวอย่าง:
น้ำหนัก: 70.1
% ไขมัน: 19.3
มวลกล้ามเนื้อโครงร่าง: 32.1
ไขมันในช่องท้อง: 5
BMR: 1592`;

// Body-composition scans (InBody or similar) are periodic, not everyday —
// unlike the water card (see WaterLogCard), a growing list of past entries
// here isn't clutter, since there's realistically only a handful a year.
// Lets someone paste in whatever their InBody printout/app export shows
// (only weight is required, since not every scan reports every field), and
// once a scan has a body-fat%, src/lib/nutrition.ts automatically switches
// from the plain weight-based BMR formula to Katch-McArdle for every
// target shown across the app.
export function BodyCompositionCard({
  entries,
  autoOpen = false,
}: {
  entries: BodyCompositionEntry[];
  // Set from the [+] quick-action sheet's "บันทึกผลตรวจ InBody" shortcut
  // (?quick=inbody) — forces the form open and scrolls to it immediately,
  // rather than landing on the page and leaving the user to scroll down
  // and find/expand this card themselves.
  autoOpen?: boolean;
}) {
  const t = useTranslations("nutrition.bodyCompositionCard");
  // See nutrition-profile-form.tsx's identical comment — unique ids for
  // the 5 `<label htmlFor>`/input pairs below (found missing by an
  // axe-core "label" rule re-check).
  const uid = useId();
  const locale = useLocale();
  const dateLocale = locale === "en" ? "en-US" : "th-TH";
  const kgUnit = locale === "en" ? "kg" : "กก.";
  const router = useRouter();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [showForm, setShowForm] = useState(entries.length === 0 || autoOpen);

  useEffect(() => {
    if (autoOpen) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Only ever meant to fire once, right after landing from the shortcut —
    // not on every re-render this component happens to go through.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [weightKg, setWeightKg] = useState("");
  const [bodyFatPercent, setBodyFatPercent] = useState("");
  const [skeletalMuscleMassKg, setSkeletalMuscleMassKg] = useState("");
  const [visceralFatLevel, setVisceralFatLevel] = useState("");
  const [inbodyReportedBmr, setInbodyReportedBmr] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<"manual" | "import">("manual");
  const [pasteText, setPasteText] = useState("");
  const [copied, setCopied] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(AI_PROMPT_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setImportNotice(t("copyFailed"));
    }
  }

  function applyParsedText() {
    const parsed = parseBodyCompositionText(pasteText);
    if (parsed.weightKg !== null) setWeightKg(String(parsed.weightKg));
    if (parsed.bodyFatPercent !== null) setBodyFatPercent(String(parsed.bodyFatPercent));
    if (parsed.skeletalMuscleMassKg !== null) setSkeletalMuscleMassKg(String(parsed.skeletalMuscleMassKg));
    if (parsed.visceralFatLevel !== null) setVisceralFatLevel(String(parsed.visceralFatLevel));
    if (parsed.inbodyReportedBmr !== null) setInbodyReportedBmr(String(parsed.inbodyReportedBmr));

    const missing = [
      parsed.weightKg === null && "น้ำหนัก",
      parsed.bodyFatPercent === null && "% ไขมัน",
      parsed.skeletalMuscleMassKg === null && "มวลกล้ามเนื้อ",
      parsed.visceralFatLevel === null && "ไขมันช่องท้อง",
      parsed.inbodyReportedBmr === null && "BMR",
    ].filter(Boolean) as string[];

    if (parsed.weightKg === null) {
      setImportNotice(t("import.couldNotReadAny"));
      return;
    }
    setImportNotice(missing.length > 0 ? t("import.couldNotReadSome", { fields: missing.join(", ") }) : null);
    setMode("manual");
  }

  const latest = entries[0] as BodyCompositionEntry | undefined;
  const recent = entries.slice(0, 6);
  // entries arrives newest-first (for the "latest" summary above and the
  // delete-chip row below); the trend charts need oldest-to-newest instead,
  // same convention as WeightTrendChart's points. Each metric is optional
  // per scan, so filtered independently — a scan missing body-fat% (say)
  // just isn't a data point for that chart, it doesn't break the other one.
  const oldestFirst = [...entries].reverse();
  const fatPoints: BodyMetricPoint[] = oldestFirst
    .filter((e): e is BodyCompositionEntry & { bodyFatPercent: number } => e.bodyFatPercent !== null)
    .map((e) => ({ loggedAtMs: e.loggedAtMs, value: e.bodyFatPercent }));
  const musclePoints: BodyMetricPoint[] = oldestFirst
    .filter((e): e is BodyCompositionEntry & { skeletalMuscleMassKg: number } => e.skeletalMuscleMassKg !== null)
    .map((e) => ({ loggedAtMs: e.loggedAtMs, value: e.skeletalMuscleMassKg }));

  async function save() {
    const w = Number(weightKg);
    if (!Number.isFinite(w) || w <= 0) {
      setError(t("invalidWeight"));
      return;
    }
    setError(null);
    setSaving(true);
    const res = await fetch("/api/body-composition/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        weightKg: w,
        bodyFatPercent: bodyFatPercent || undefined,
        skeletalMuscleMassKg: skeletalMuscleMassKg || undefined,
        visceralFatLevel: visceralFatLevel || undefined,
        inbodyReportedBmr: inbodyReportedBmr || undefined,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setWeightKg("");
      setBodyFatPercent("");
      setSkeletalMuscleMassKg("");
      setVisceralFatLevel("");
      setInbodyReportedBmr("");
      setPasteText("");
      setImportNotice(null);
      setMode("manual");
      setShowForm(false);
      router.refresh();
    } else {
      setError(t("saveFailed"));
    }
  }

  async function deleteEntry(id: string) {
    const res = await fetch(`/api/body-composition/log/${id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
  }

  return (
    <div ref={cardRef} className="mb-6 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-violet-500/10 text-violet-400">
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9c0-3.9 3.1-7 7-7s7 3.1 7 7"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M9 12h6M12 9v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <h2 className="font-medium">{t("title")}</h2>
        </div>
        {entries.length > 0 && (
          <button onClick={() => setShowForm((v) => !v)} className="text-xs text-neutral-500 hover:text-neutral-300">
            {showForm ? t("close") : t("addEntry")}
          </button>
        )}
      </div>

      {latest ? (
        <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <p className="font-semibold text-neutral-200">{t("kgValue", { value: latest.weightKg.toFixed(1) })}</p>
            <p className="text-xs text-neutral-500">{t("weight")}</p>
          </div>
          <div>
            <p className="font-semibold text-neutral-200">{latest.bodyFatPercent !== null ? `${latest.bodyFatPercent.toFixed(1)}%` : "-"}</p>
            <p className="text-xs text-neutral-500">{t("bodyFatPercent")}</p>
          </div>
          <div>
            <p className="font-semibold text-neutral-200">
              {latest.skeletalMuscleMassKg !== null ? t("kgValue", { value: latest.skeletalMuscleMassKg.toFixed(1) }) : "-"}
            </p>
            <p className="text-xs text-neutral-500">{t("muscleMass")}</p>
          </div>
          <div>
            <p className="font-semibold text-neutral-200">{latest.visceralFatLevel !== null ? latest.visceralFatLevel : "-"}</p>
            <p className="text-xs text-neutral-500">{t("visceralFat")}</p>
          </div>
        </div>
      ) : (
        <p className="mb-4 text-xs text-neutral-600">{t("noData")}</p>
      )}

      {latest?.bodyFatPercent !== null && latest !== undefined && (
        <p className="mb-4 rounded-lg bg-violet-500/10 px-3 py-2 text-xs text-violet-400">
          {t("katchMcArdleNotice")}{" "}
          <Link href="/dashboard/knowledge" className="underline hover:text-violet-300">
            {t("seeHowItsCalculated")}
          </Link>
        </p>
      )}

      {(fatPoints.length >= 2 || musclePoints.length >= 2) && (
        <div className="mb-4 space-y-4">
          {fatPoints.length >= 2 && (
            <div>
              <p className="mb-1 text-xs font-medium text-neutral-400">{t("bodyFatTrend")}</p>
              <BodyMetricTrendChart points={fatPoints} color="#a78bfa" unit="%" />
            </div>
          )}
          {musclePoints.length >= 2 && (
            <div>
              <p className="mb-1 text-xs font-medium text-neutral-400">{t("muscleMassTrend")}</p>
              <BodyMetricTrendChart points={musclePoints} color="#34d399" unit={kgUnit} higherIsBetter />
            </div>
          )}
        </div>
      )}

      {showForm && (
        <div className="mb-2 space-y-2 rounded-xl border border-neutral-800 bg-neutral-900/60 p-3">
          <div className="flex gap-1.5 text-xs">
            <button
              onClick={() => setMode("manual")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                mode === "manual" ? "bg-violet-600 text-white" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {t("manualEntry")}
            </button>
            <button
              onClick={() => setMode("import")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                mode === "import" ? "bg-violet-600 text-white" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {t("importFromAI")}
            </button>
          </div>

          {mode === "import" ? (
            <div className="space-y-2">
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-3">
                <p className="text-xs text-neutral-400">{t("import.step1")}</p>
                <button
                  type="button"
                  onClick={copyPrompt}
                  className="mt-2 rounded-lg border border-neutral-700 px-3 py-1.5 text-xs font-medium text-neutral-300 transition hover:border-neutral-600 hover:bg-neutral-800"
                >
                  {copied ? t("import.copied") : t("import.copyPrompt")}
                </button>
                <p className="mt-2 text-xs text-neutral-400">{t("import.step2")}</p>
              </div>
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`น้ำหนัก: 70.1\n% ไขมัน: 19.3\nมวลกล้ามเนื้อโครงร่าง: 32.1\nไขมันในช่องท้อง: 5\nBMR: 1592`}
                rows={6}
                className={`${INPUT_CLASS} resize-y font-mono text-xs`}
              />
              {importNotice && <p className="text-xs text-amber-400">{importNotice}</p>}
              <button
                onClick={applyParsedText}
                disabled={!pasteText.trim()}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
              >
                {t("import.convert")}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] text-neutral-500" htmlFor={`${uid}-weight`}>{t("weightKgRequired")}</label>
                  <input
                    id={`${uid}-weight`}
                    type="number"
                    min="1"
                    step="0.1"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-neutral-500" htmlFor={`${uid}-body-fat`}>{t("bodyFatPercentOptional")}</label>
                  <input
                    id={`${uid}-body-fat`}
                    type="number"
                    min="0"
                    step="0.1"
                    value={bodyFatPercent}
                    onChange={(e) => setBodyFatPercent(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-neutral-500" htmlFor={`${uid}-skeletal-muscle`}>{t("skeletalMuscleMass")}</label>
                  <input
                    id={`${uid}-skeletal-muscle`}
                    type="number"
                    min="0"
                    step="0.1"
                    value={skeletalMuscleMassKg}
                    onChange={(e) => setSkeletalMuscleMassKg(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-neutral-500" htmlFor={`${uid}-visceral-fat`}>{t("visceralFatLevel")}</label>
                  <input
                    id={`${uid}-visceral-fat`}
                    type="number"
                    min="0"
                    value={visceralFatLevel}
                    onChange={(e) => setVisceralFatLevel(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-neutral-500" htmlFor={`${uid}-bmr`}>{t("inbodyReportedBmr")}</label>
                <input
                  id={`${uid}-bmr`}
                  type="number"
                  min="0"
                  value={inbodyReportedBmr}
                  onChange={(e) => setInbodyReportedBmr(e.target.value)}
                  className={`${INPUT_CLASS} w-32`}
                />
              </div>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <button
                onClick={save}
                disabled={saving || !weightKg}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
              >
                {saving ? t("saving") : t("saveEntry")}
              </button>
            </>
          )}
        </div>
      )}

      {recent.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {recent.map((e) => (
            <button
              key={e.id}
              onClick={() => deleteEntry(e.id)}
              title={t("tapToDelete")}
              className="flex items-center gap-1 rounded-full border border-neutral-800 bg-neutral-900/60 px-2.5 py-1 text-xs text-neutral-400 transition hover:border-red-800 hover:text-red-300"
            >
              {new Date(e.loggedAtMs).toLocaleDateString(dateLocale, { day: "numeric", month: "short" })} · {e.weightKg.toFixed(1)}
              {kgUnit}
              {e.bodyFatPercent !== null && ` · ${e.bodyFatPercent.toFixed(1)}%`}
              <svg viewBox="0 0 20 20" fill="none" className="h-2.5 w-2.5">
                <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
