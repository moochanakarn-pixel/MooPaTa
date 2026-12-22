import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        strava: "#fc4c02",
        // Text color for normal/small-size text sitting on a solid
        // `bg-[#fc4c02]` fill (button/badge/tab labels, the date-strip's
        // selected-day number, the avatar-initial circle). Found by the
        // same axe-core audit as the neutral/accent fixes below: white
        // text on this brand orange only clears 3.40:1 (passes the 3:1
        // large-text threshold but fails 4.5:1 for normal text) — the app
        // owner chose to keep the orange itself unchanged and darken the
        // text instead. `#1f1a16` gives 5.07:1 against `#fc4c02` (and more
        // against the lighter `#ff8a3d` end of the avatar gradient), well
        // past the 4.5:1 minimum with the same kind of safety margin used
        // elsewhere in this file. Deliberately NOT applied to large/bold
        // text that already clears 3:1 as-is (e.g. the landing page's
        // `text-5xl font-extrabold` "MooPaTa" heading) — those need no
        // change and switching them would just be an unrequested
        // visual tweak.
        "strava-ink": "#1f1a16",
        // Every page/card/text color in this app is built from the
        // `neutral` scale (bg-neutral-950 for the page, bg-neutral-900 for
        // cards, text-neutral-100..600 for text) — the app was designed
        // dark-first, so low numbers were the *brightest* shades (near-white
        // text) and high numbers the *darkest* (near-black backgrounds).
        // This inverts that scale's actual colors (numbers keep the same
        // meaning to every component: 100 = highest-emphasis text, 950 =
        // page background) into a warm cream palette instead, so the whole
        // app reads as a light theme without touching any component.
        // 500/600/700 darkened from an earlier pass that only checked them
        // "by eye" against the cream background — an automated audit
        // (axe-core, run against every main page at the viewport this app
        // is actually used at) found `text-neutral-500`/`-600` failing
        // WCAG AA's 4.5:1 text-contrast minimum in ~235 places app-wide
        // (every page has secondary/hint text in one of these two shades),
        // and the rare `-700` text usage (e.g. the settings page's build
        // version footnote) failing the same way. Recomputed each to the
        // least-darkened value that still clears 4.5:1 (with a small
        // safety margin, 4.6+) against the lightest background this text
        // actually sits on in practice — **not** neutral-900 (`#fffdf8`,
        // the brightest card fill, which turned out to be an overly
        // optimistic guess the first time around): most of this text sits
        // directly on the page background itself (`#f5efe1`/neutral-950,
        // or `#f5efe0` once blended with a semi-transparent ancestor),
        // which is measurably darker than neutral-900 and so demands a
        // darker foreground than checking against neutral-900 alone would
        // suggest — verified by re-running the audit and reading each
        // failure's actual rendered background color, not assumed from
        // the token's nominal value. 600/700 end up very close to 500 and
        // to each other now (clearing 4.5:1 against a near-white
        // background forces roughly the same absolute darkness regardless
        // of the starting hue) — the 3-shades-of-subtlety distinction
        // mostly collapses, but that's the correct trade-off: a reader who
        // can't resolve the text at all doesn't benefit from a 4th
        // emphasis tier. (One further exception — the account-deletion
        // warning section's unusually tinted background — needed its own
        // local fix rather than darkening this token even further; see
        // settings/page.tsx.)
        neutral: {
          100: "#2a2420",
          200: "#3d3630",
          300: "#524a42",
          400: "#6b6259",
          500: "#716a60",
          600: "#706960",
          700: "#70695d",
          800: "#e8e0d0",
          900: "#fffdf8",
          950: "#f5efe1",
        },
        // These accent colors are used as *text* directly on the cream
        // background (badges, warnings, chart labels). The "-300" shades
        // were already darkened in an earlier pass — re-verified here
        // against the real worst-case background (lime-300/amber-300 were
        // actually right at the edge and needed a touch more; the rest
        // cleared 4.5:1 comfortably) — but "-300" turned out to be barely
        // used anywhere (0-4 files per color). "-400" is the shade actually
        // used for this app's accent text throughout (5-19 files per
        // color) and it was never retuned, so the axe audit above caught
        // it failing 4.5:1 for every one of these colors except violet
        // (whose "-400" already happened to pass; rose's "-400" looked
        // fine against the plain page too but still needed darkening once
        // sitting on its own lightly-tinted badge background — see below).
        // Two routes (the "ถ่ายรูปพร้อมไกด์"/"ดาวน์โหลด Recap" buttons) use
        // `cyan-500`/`amber-500` directly — Tailwind's own defaults, never
        // touched by this file before — which failed far worse (2.1-2.4:1);
        // added explicit overrides for those two shades for the same
        // reason, and `amber-600` similarly for two solid buttons that pair
        // it with white text (`bg-amber-600 text-white` — a plain
        // foreground/background pair, not a translucent badge, but same
        // underlying problem: a shade never checked against anything but
        // the dark theme it was first picked for).
        //
        // Separately (not a token change, see the individual components):
        // several warning/highlight badges across the app use `bg-{color}-
        // 900`/`-950` at low opacity as a translucent tint — a pattern that
        // made sense when this app had a near-black page background (a
        // dark, nearly-opaque color at 10-40% opacity over near-black stays
        // dark and subtle) but backfires once composited onto this cream
        // background instead: even a fairly faint tint of a color that dark
        // pulls the local background down several steps, and the "-300"/
        // "-400" text sitting on it (tuned for the *plain* cream page) can
        // fail 4.5:1 there even though it passes everywhere else. Fixed at
        // each call site by swapping the overlay to that color's own light
        // "-200" default shade instead (same visual effect — a faint color
        // wash — without darkening the result), not by touching the "-900"/
        // "-950" values here, since those still need to stay dark wherever
        // they're used for *borders* (checked against a much looser 3:1
        // UI-component threshold, not 4.5:1, and a border needs to read as
        // a visible line against the page either way).
        // Every other shade (500/600/900 etc. used for solid button/badge
        // fills not covered above, and the "-300"s above) is untouched —
        // those already read fine regardless of page background.
        red: { 300: "#b91c1c", 400: "#dc2626" },
        lime: { 300: "#4a770e", 400: "#477209" },
        amber: { 300: "#ad5009", 400: "#a15804", 500: "#956007", 600: "#b06005" },
        emerald: { 300: "#047857", 400: "#047b56" },
        sky: { 300: "#0369a1", 400: "#0270a9" },
        orange: { 300: "#c2410c", 400: "#b94609" },
        cyan: { 300: "#0e7490", 400: "#067590", 500: "#04768a" },
        violet: { 300: "#6d28d9", 400: "#7c3aed" },
        rose: { 300: "#be123c", 400: "#cb1a41" },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      backgroundImage: {
        "glow-orange":
          "radial-gradient(600px circle at var(--x, 50%) var(--y, 0%), rgba(252,76,2,0.18), transparent 60%)",
      },
    },
  },
  plugins: [],
};

export default config;
