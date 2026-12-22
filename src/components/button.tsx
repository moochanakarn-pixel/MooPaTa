"use client";

// Shared button primitives — pulled out after an audit found ~35 files each
// defining their own <button> with full Tailwind classes repeated, ~19 of
// them near-identical copies of the same "spinner while loading" pill
// (ShareActivityButton/QuickDownloadSheet/SummaryConfigurator's download+
// share buttons were the clearest case: byte-for-byte the same markup in
// 3 files, which is exactly why a bug fixed in one of them — the "click
// twice, get two files" issue — had to be re-applied by hand in the other
// two). Consolidating here means the next visual/behavioral fix (another
// contrast pass, a new disabled state, etc.) lands once instead of N times.
//
// Marked "use client" because every real usage needs an onClick — every
// current call site is already a client component itself, so passing
// handlers in is the ordinary same-client-tree case, not the
// server->client function-prop restriction that bit QuickDownloadSheet's
// old `buildHref` callback prop (see CLAUDE.md).
//
// Intentionally not trying to cover every button shape in the app in this
// first pass (e.g. the bottom-nav icons, the bottom-sheet bg-[#fc4c02]
// solid-fill date/toggle switches elsewhere) — this covers the patterns
// that were already proven to be exact duplicates across multiple files,
// not every button that merely looks similar.

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={`animate-spin ${className}`}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.7" strokeOpacity="0.3" />
      <path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  // "ghost" is a plain text link (no box, no padding) — found duplicated as
  // the "ปิด" close-link across 3 panels, always at text-xs with no size
  // variation, so `size` is ignored for it (see GHOST_CLASS below) rather
  // than forcing it through the sm/md/lg padding scale it was never part of.
  // "light" (off-white, dark text) is the pre-login auth forms' submit
  // button (email-auth-form, reset-password-form) — exact duplicate of
  // each other, kept as its own variant rather than forced onto "primary"
  // since the brand orange is deliberately absent from those two pages.
  variant?: "primary" | "secondary" | "danger" | "ghost" | "light";
  // xs = same box as sm but text-xs, not text-sm — the "copy prompt"/inline
  // row-action buttons (AI-import panels, diary row edit/delete pairs) that
  // turned out to be a genuinely separate, smaller duplicate cluster from
  // sm's own call sites once audited; not safely reachable by overriding
  // sm's text-sm via `className` (conflicting Tailwind utilities resolve by
  // the generated stylesheet's own class order, not by DOM/string order, so
  // "append text-xs after text-sm" isn't a reliable override).
  // sm = inline chip (list-row actions, small toggles). md = the app's
  // everyday form-submit/cancel pair (settings forms, food/activity panels —
  // by far the most common size once audited, ~15 files). lg = the big
  // full-width CTA the 3 download/share sheets use — kept distinct from md
  // (not renamed/reused) specifically so wave 1's already-shipped,
  // already-tested buttons don't silently resize when md's own meaning
  // changed in wave 2; those 3 files now pass size="lg" explicitly.
  size?: "xs" | "sm" | "md" | "lg";
  // Swaps in a spinner + `loadingLabel` (or `children` if no `loadingLabel`
  // given) and disables the button — the exact "fetch in flight, don't let
  // a second click fire a second request" pattern every share/download
  // button in the app already needed by hand.
  loading?: boolean;
  loadingLabel?: React.ReactNode;
  // Left-aligned icon, hidden (replaced by the spinner) while loading.
  icon?: React.ReactNode;
  children?: React.ReactNode;
}

const SIZE_CLASS: Record<NonNullable<ButtonProps["size"]>, string> = {
  xs: "gap-1.5 rounded-lg px-3 py-1.5 text-xs",
  sm: "gap-1.5 rounded-lg px-3 py-1.5 text-sm",
  md: "gap-2 rounded-lg px-4 py-2 text-sm",
  lg: "gap-2 rounded-xl px-4 py-3 text-sm",
};

// font-medium lives per-variant rather than in the shared base class so
// "ghost" (a plain muted text link, not a CTA) doesn't get it either —
// appending a conflicting font-weight utility via `className` to override it
// would depend on Tailwind's generated stylesheet order, not DOM order, so
// it's not a safe way to opt out.
const VARIANT_CLASS: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary: "font-medium bg-[#fc4c02] text-strava-ink hover:bg-[#e04402]",
  // `hover:border-neutral-600` added in wave 2 — half of this pattern's
  // real call sites only lightened the border on hover, half only filled
  // the background; doing both together is a strict superset of either,
  // not a removal, so it's safe to apply everywhere this variant is used.
  secondary: "font-medium border border-neutral-700 text-neutral-300 hover:border-neutral-600 hover:bg-neutral-800",
  // Destructive actions (delete activity, delete account) — found as a
  // genuine byte-for-byte duplicate across 2 files in the wave-2 audit,
  // same bar as everything else pulled into this file.
  danger: "font-medium border border-red-900/60 bg-red-200/25 text-red-300 hover:border-red-800 hover:bg-red-200/40",
  ghost: "text-xs text-neutral-500 hover:text-neutral-300",
  light: "font-semibold bg-neutral-100 text-neutral-900 hover:bg-white",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingLabel,
  icon,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const sizeClass = variant === "ghost" ? "" : SIZE_CLASS[size];
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center transition disabled:cursor-not-allowed disabled:opacity-60 ${sizeClass} ${VARIANT_CLASS[variant]} ${className}`}
      {...rest}
    >
      {loading ? (
        <>
          <Spinner />
          {loadingLabel ?? children}
        </>
      ) : (
        <>
          {icon}
          {children}
        </>
      )}
    </button>
  );
}

// Square icon-only button (close/edit/delete/reorder-arrow style controls) —
// `aria-label` is required rather than optional, matching the a11y pass
// that already went through every icon-only button in the app by hand (see
// CLAUDE.md's "### 7. Accessibility"): a button with no visible text needs
// one, and making it required here means a future call site can't quietly
// skip it the way several already-fixed ones once did.
export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
}

export function IconButton({ className = "", type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      className={`-m-1 rounded-lg p-1 text-neutral-500 transition hover:bg-neutral-800 hover:text-neutral-300 ${className}`}
      {...rest}
    />
  );
}

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

// The "pill of equal-width tab buttons, active one filled orange" pattern
// used for date-mode/language/card-style pickers — `size` doubles as the
// contrast choice, not just text size: every current sheet usage (nested
// inside a solid bg-neutral-900 sheet) needs the darker bg-neutral-950 +
// smaller text to read as "a control inside a panel" rather than a second
// top-level section, while every page-level usage (sitting directly in a
// bg-neutral-900/40 card) uses bg-neutral-900 + normal text. If a future
// usage needs to pick these independently, a `className` override on the
// container is the escape hatch rather than adding a third prop up front.
//
// `variant: "inline"` is the other genuine duplicate found in wave 2 —
// settings' UnitToggle and LocaleToggle, byte-for-byte the same markup as
// each other but visually distinct from the "bar" pattern above (content-
// sized, not flex-1; bordered; rounded-lg container instead of rounded-xl):
// a compact standalone 2-option picker, not a full-width tab bar. Kept as a
// variant rather than forcing one shape to fit both, same reasoning as
// Button's size tiers not being collapsed into each other.
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  variant = "bar",
  disabled = false,
  className = "",
}: {
  // `readonly` so a caller's `as const` option array (needed to narrow
  // `value`'s literal type for useState) can be passed without an extra
  // `[...array]` copy just to satisfy variance.
  options: readonly SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  variant?: "bar" | "inline";
  // Applies to every option at once (the toggle flips optimistically then
  // locks while the save request is in flight) — not a per-option disabled,
  // which no current caller of either variant needs.
  disabled?: boolean;
  className?: string;
}) {
  if (variant === "inline") {
    return (
      <div className={`inline-flex rounded-lg border border-neutral-800 bg-neutral-900/60 p-1 ${className}`}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            disabled={disabled}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              value === o.value ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:text-neutral-200"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    );
  }
  const textClass = size === "sm" ? "text-xs" : "text-sm";
  const bgClass = size === "sm" ? "bg-neutral-950" : "bg-neutral-900";
  return (
    <div className={`flex gap-2 rounded-xl p-1 ${bgClass} ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          disabled={disabled}
          className={`flex-1 rounded-lg px-3 py-2 font-medium transition disabled:cursor-not-allowed ${textClass} ${
            value === o.value ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
