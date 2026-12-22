// Shared "shimmer bar" primitive for loading-skeleton states. Pairs with
// button.tsx's Spinner: a bare spinner gives no hint of what's about to
// appear, so the app's two AI-wait spots (photo-meal-panel.tsx's and
// log-activity-form.tsx's photo-mode analyze-photo calls — the only two
// places in the app that fetch a vision API and block on the response;
// every other "AI" panel just parses pasted text locally with no network
// wait at all) each compose this into bars shaped like their own real
// result (food rows / form fields) instead of a shapeless spinner box, so
// the skeleton settles into place rather than being replaced by a layout
// jump once the response lands.
export function SkeletonBar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-neutral-800 ${className}`} />;
}
