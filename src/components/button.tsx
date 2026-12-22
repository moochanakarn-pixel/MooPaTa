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
  variant?: "primary" | "secondary";
  size?: "sm" | "md";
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
  sm: "gap-1.5 rounded-lg px-3 py-1.5 text-sm",
  md: "gap-2 rounded-xl px-4 py-3 text-sm",
};

const VARIANT_CLASS: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary: "bg-[#fc4c02] text-strava-ink hover:bg-[#e04402]",
  secondary: "border border-neutral-700 text-neutral-300 hover:bg-neutral-800",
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
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${SIZE_CLASS[size]} ${VARIANT_CLASS[variant]} ${className}`}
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
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className = "",
}: {
  // `readonly` so a caller's `as const` option array (needed to narrow
  // `value`'s literal type for useState) can be passed without an extra
  // `[...array]` copy just to satisfy variance.
  options: readonly SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  const textClass = size === "sm" ? "text-xs" : "text-sm";
  const bgClass = size === "sm" ? "bg-neutral-950" : "bg-neutral-900";
  return (
    <div className={`flex gap-2 rounded-xl p-1 ${bgClass} ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex-1 rounded-lg px-3 py-2 font-medium transition ${textClass} ${
            value === o.value ? "bg-[#fc4c02] text-strava-ink" : "text-neutral-400 hover:text-neutral-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
