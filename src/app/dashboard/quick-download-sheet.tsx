"use client";

import { useEffect, useState } from "react";
import { Button, IconButton, SegmentedControl } from "@/components/button";

export type ShareLang = "th" | "en";

// A small bottom sheet wrapping the "just a download link, no other
// options" share/download buttons (weekly trend, monthly period
// comparison, monthly nutrition summary) — the fuller pickers
// (ShareActivityButton, SummaryConfigurator) already have their own sheet/
// page with extra style/bg controls and just gain a language row inline;
// this one exists so those three simpler buttons can offer the same
// language choice without three near-identical sheet implementations.
//
// `hrefBase` is the share-card URL *without* `lang` (the caller owns
// whatever other query params that route needs, e.g. range=week/month) —
// this component appends `lang` itself. A plain string rather than a
// `(lang) => string` callback deliberately, because some callers
// (dashboard/nutrition/page.tsx) are Server Components: a function prop
// can't be serialized across the server->client boundary ("Functions
// cannot be passed directly to Client Components"), while a string can.
export function QuickDownloadSheet({
  triggerLabel,
  triggerClassName,
  sheetTitle,
  languageLabel,
  hideLogoLabel,
  downloadLabel,
  shareLabel,
  generatingLabel,
  downloadFailedLabel,
  previewLoadingLabel,
  previewAlt,
  closeLabel,
  defaultLang,
  hrefBase,
  forceTransparent = true,
}: {
  triggerLabel: string;
  triggerClassName: string;
  sheetTitle: string;
  languageLabel: string;
  hideLogoLabel: string;
  downloadLabel: string;
  shareLabel: string;
  generatingLabel: string;
  downloadFailedLabel: string;
  previewLoadingLabel: string;
  previewAlt: string;
  closeLabel: string;
  defaultLang: ShareLang;
  hrefBase: string;
  // Default true to keep every existing caller's behavior (weekly/monthly
  // trend, nutrition summary) exactly as it was — those are meant to be
  // layered onto an IG/Line story photo, so the card's own opaque
  // background would just get in the way. The daily-summary download on
  // the food diary (food-log-view.tsx) is the one caller that passes
  // `false`: that card is meant to be viewed on its own (sent straight to a
  // coach in a chat), where `?bg=transparent`'s heavy multi-direction text
  // outline — built so text stays legible over an arbitrary photo — just
  // reads as a cartoonish sticker against whatever solid color the
  // recipient's gallery/viewer app fills transparent pixels with instead.
  // The route's own gradient background and (for non-transparent) lack of
  // any text-shadow at all already is the properly designed look; this
  // flag just stops this component from overriding that with `bg=
  // transparent` unconditionally the way it does for every other caller.
  forceTransparent?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<ShareLang>(defaultLang);
  // Not persisted — a one-off choice per download, same treatment as `lang`.
  const [hideLogo, setHideLogo] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [canWebShare, setCanWebShare] = useState(false);

  useEffect(() => {
    setCanWebShare(typeof navigator !== "undefined" && "share" in navigator && "canShare" in navigator);
  }, []);

  // Transparent by default — background used to be a user choice here too
  // (like ShareActivityButton/SummaryConfigurator's own cards) but was
  // removed to cut down on decisions in this sheet. See `forceTransparent`
  // above for the one caller that opts out.
  const href = `${hrefBase}${hrefBase.includes("?") ? "&" : "?"}lang=${lang}${forceTransparent ? "&bg=transparent" : ""}${
    hideLogo ? "&logo=hide" : ""
  }`;

  // Fetches the PNG ourselves instead of a plain `<a href download>` — the
  // route behind `hrefBase` can be genuinely slow to render (real Satori/
  // next-og work per request, no cache hit for a combo nobody's previewed
  // yet), and a bare `<a>` click gives no way to know a download is even in
  // flight. Without that feedback the natural next move is clicking
  // download again, which used to fire a second independent request and
  // leave the browser saving two files under different names once both
  // finished. `downloading` disables the button for the duration so a
  // second click during that wait is a no-op — the filename comes from the
  // route's own Content-Disposition header rather than being duplicated
  // here, since this component fronts more than one route (period range=
  // week/month, nutrition) with different names.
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
    const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? "moopata-share.png";
    return { blob, filename };
  }

  async function handleDownload() {
    if (downloading || sharing) return;
    setDownloading(true);
    setDownloadFailed(false);
    try {
      const { blob, filename } = await fetchImage();
      saveBlob(blob, filename);
      setOpen(false);
    } catch (err) {
      console.error("Share card download failed", err);
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }

  // Same Web Share API pattern as ShareActivityButton — lets the OS share
  // sheet hand the PNG straight to IG Story/Line/etc. Feature-detected
  // (`canWebShare`), re-checks `canShare({ files })` at share time since
  // support for the API existing doesn't guarantee this browser can share
  // files specifically, and falls back to the same save-to-disk path as
  // the download button when it can't.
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
      setOpen(false);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      console.error("Web Share failed", err);
      setDownloadFailed(true);
    } finally {
      setSharing(false);
    }
  }

  // Same debounce-then-swap pattern as ShareActivityButton/
  // SummaryConfigurator's own previews — avoids re-running the actual
  // next/og image generation on every click before the choice settles.
  const [previewHref, setPreviewHref] = useState(href);
  const [previewLoading, setPreviewLoading] = useState(true);
  useEffect(() => {
    if (!open || href === previewHref) return;
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      setPreviewHref(href);
    }, 300);
    return () => clearTimeout(timer);
  }, [open, href, previewHref]);

  // Same reasoning as ShareActivityButton's identical effect — tap-outside
  // already closes the sheet, this adds Escape as the other conventional
  // way to dismiss it.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button
        onClick={() => {
          // Otherwise a failed download's error message survives closing
          // the sheet and reappears immediately on reopen, before any new
          // attempt — looks like the fresh open itself just failed.
          setDownloadFailed(false);
          setOpen(true);
        }}
        className={triggerClassName}
      >
        {triggerLabel}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/60" onClick={() => setOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-neutral-800 bg-neutral-900 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-neutral-700" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium text-neutral-200">{sheetTitle}</h2>
              <IconButton onClick={() => setOpen(false)} aria-label={closeLabel}>
                <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5">
                  <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </IconButton>
            </div>

            <p className="mb-1.5 text-xs text-neutral-500">{languageLabel}</p>
            <SegmentedControl
              size="sm"
              className="mb-4"
              value={lang}
              onChange={setLang}
              options={[
                { value: "th", label: "ไทย" },
                { value: "en", label: "English" },
              ]}
            />

            <label className="mb-4 flex items-center gap-2 text-xs text-neutral-400">
              <input
                type="checkbox"
                checked={hideLogo}
                onChange={(e) => setHideLogo(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-700 bg-neutral-950 accent-[#fc4c02]"
              />
              {hideLogoLabel}
            </label>

            <div
              className="relative mx-auto mb-4 aspect-[9/16] w-full max-w-[200px] overflow-hidden rounded-xl"
              style={{ backgroundImage: "repeating-conic-gradient(#3f3f46 0% 25%, #27272a 0% 50%)", backgroundSize: "16px 16px" }}
            >
              {previewLoading && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-neutral-500">{previewLoadingLabel}</div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={previewHref}
                src={previewHref}
                alt={previewAlt}
                className={`h-full w-full object-cover transition-opacity ${previewLoading ? "opacity-0" : "opacity-100"}`}
                ref={(el) => {
                  if (el?.complete) setPreviewLoading(false);
                }}
                onLoad={() => setPreviewLoading(false)}
                onError={() => setPreviewLoading(false)}
              />
            </div>

            <div className="flex gap-2">
              {canWebShare && (
                <Button
                  variant="primary"
                  className="flex-1"
                  size="lg"
                  onClick={handleShare}
                  disabled={downloading || sharing}
                  loading={sharing}
                  loadingLabel={generatingLabel}
                  icon={
                    <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                      <path d="M10 3v9M6.5 6.5 10 3l3.5 3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 10v5.5A1.5 1.5 0 0 0 6.5 17h7a1.5 1.5 0 0 0 1.5-1.5V10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    </svg>
                  }
                >
                  {shareLabel}
                </Button>
              )}
              <Button
                variant={canWebShare ? "secondary" : "primary"}
                className={canWebShare ? "flex-none" : "flex-1"}
                size="lg"
                onClick={handleDownload}
                disabled={downloading || sharing}
                loading={downloading}
                loadingLabel={generatingLabel}
                icon={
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
                }
              >
                {downloadLabel}
              </Button>
            </div>
            {downloadFailed && <p className="mt-2 text-center text-xs text-red-400">{downloadFailedLabel}</p>}
          </div>
        </div>
      )}
    </>
  );
}
