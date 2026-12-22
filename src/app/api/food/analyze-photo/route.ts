import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { analyzeFoodPhoto, FoodPhotoAnalysisError, type ImageMediaType } from "@/lib/food-photo-analyze";
import { getSessionUserId } from "@/lib/session";

// Kept well under Anthropic's 10MB base64 request limit — base64 inflates
// raw bytes by ~4/3, so 7MB raw caps out around 9.3MB encoded.
const MAX_BYTES = 7 * 1024 * 1024;

// Quietly trimmed/truncated rather than rejecting the whole request —
// same convention as Activity.notes (optionalNotes() in
// activity-validation.ts): a note cut off at the end is easy to notice and
// retype, unlike a silently-wrong calorie estimate.
const MAX_NOTE_LENGTH = 300;

// Sniffs the real file signature rather than trusting the client's declared
// type — same pattern as avatar-storage.ts/progress-photo-storage.ts.
function sniffImageType(buf: Buffer): ImageMediaType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 413 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const mediaType = sniffImageType(buf);
  if (!mediaType) {
    return NextResponse.json({ error: "invalid_type" }, { status: 400 });
  }

  const noteRaw = form?.get("note");
  const note = typeof noteRaw === "string" ? noteRaw.trim().slice(0, MAX_NOTE_LENGTH) : "";

  try {
    const { dishName, items } = await analyzeFoodPhoto(buf.toString("base64"), mediaType, note || null);
    return NextResponse.json({ dishName, items });
  } catch (err) {
    if (err instanceof FoodPhotoAnalysisError) {
      const status = err.message === "missing_api_key" ? 503 : 502;
      return NextResponse.json({ error: err.message === "missing_api_key" ? "ai_not_configured" : "ai_failed" }, { status });
    }
    // Most-specific-first: a rate limit is retryable and worth telling the
    // user apart from a generic failure; everything else from the SDK (auth,
    // connection, other API errors) collapses to the same generic message.
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    return NextResponse.json({ error: "ai_failed" }, { status: 502 });
  }
}
