import { describe, expect, it } from "vitest";
import { GRAM_UNIT, groupLogEntriesByLabel, referenceQuantity, referenceQuantityLabel } from "./food";

describe("referenceQuantity", () => {
  it("is always 100 for a gram-based food", () => {
    const food = { caloriesPer100g: 180, proteinPer100g: 10, carbPer100g: 20, fatPer100g: 6 };
    expect(referenceQuantity(food, GRAM_UNIT)).toBe(100);
  });

  it("is 1 for an ordinary discrete unit (a whole egg carries enough calories on its own)", () => {
    // Created as "2 ฟอง = 180 kcal total" -> caloriesPer100g = 90
    const food = { caloriesPer100g: 9000, proteinPer100g: 630, carbPer100g: 45, fatPer100g: 495 };
    expect(referenceQuantity(food, "ฟอง")).toBe(1);
  });

  it("falls back to 100 when 1 unit would round every field to 0 despite real data", () => {
    // Created as "250 มล. = 100 kcal total" -> caloriesPer100g = 40 (a
    // standard nutrition-label "per 100mL" ratio), so 1/100th of that
    // rounds calories/protein/carb/fat all down to 0.
    const food = { caloriesPer100g: 40, proteinPer100g: 3, carbPer100g: 4, fatPer100g: 1.5 };
    expect(referenceQuantity(food, "มล.")).toBe(100);
  });

  it("stays at 1 for a genuinely zero-calorie food (nothing to round away)", () => {
    const food = { caloriesPer100g: 0, proteinPer100g: 0, carbPer100g: 0, fatPer100g: 0 };
    expect(referenceQuantity(food, "มล.")).toBe(1);
  });
});

describe("referenceQuantityLabel", () => {
  it("matches referenceQuantity's own fallback for a divisible unit", () => {
    const food = { caloriesPer100g: 40, proteinPer100g: 3, carbPer100g: 4, fatPer100g: 1.5 };
    expect(referenceQuantityLabel(food, "มล.")).toBe("100 มล.");
  });

  it("stays '1 unit' for an ordinary discrete unit", () => {
    const food = { caloriesPer100g: 9000, proteinPer100g: 630, carbPer100g: 45, fatPer100g: 495 };
    expect(referenceQuantityLabel(food, "ฟอง")).toBe("1 ฟอง");
  });
});

describe("groupLogEntriesByLabel", () => {
  type Row = { id: string; groupLabel: string | null };
  const row = (id: string, groupLabel: string | null): Row => ({ id, groupLabel });

  it("keeps entries with no groupLabel standalone, in order", () => {
    const entries = [row("a", null), row("b", null)];
    expect(groupLogEntriesByLabel(entries)).toEqual([
      { kind: "single", entry: entries[0] },
      { kind: "single", entry: entries[1] },
    ]);
  });

  it("groups two or more entries that share a label", () => {
    const entries = [row("soup", "ทงคตสึราเมง"), row("noodles", "ทงคตสึราเมง"), row("pork", "ทงคตสึราเมง")];
    expect(groupLogEntriesByLabel(entries)).toEqual([{ kind: "group", label: "ทงคตสึราเมง", entries }]);
  });

  it("collapses a group of 1 back to a standalone row — nothing left to group with", () => {
    // e.g. the other members of this scan's batch were deleted later.
    const entries = [row("soup", "ทงคตสึราเมง")];
    expect(groupLogEntriesByLabel(entries)).toEqual([{ kind: "single", entry: entries[0] }]);
  });

  it("emits a group once, at its first member's position, and preserves standalone entries interleaved with it", () => {
    const rice = row("rice", null);
    const soup = row("soup", "ทงคตสึราเมง");
    const coffee = row("coffee", null);
    const noodles = row("noodles", "ทงคตสึราเมง");
    const entries = [rice, soup, coffee, noodles];
    expect(groupLogEntriesByLabel(entries)).toEqual([
      { kind: "single", entry: rice },
      { kind: "group", label: "ทงคตสึราเมง", entries: [soup, noodles] },
      { kind: "single", entry: coffee },
    ]);
  });

  it("keeps multiple distinct dish groups separate", () => {
    const entries = [row("soup", "ทงคตสึราเมง"), row("noodles", "ทงคตสึราเมง"), row("rice", "ข้าวผัด"), row("egg", "ข้าวผัด")];
    expect(groupLogEntriesByLabel(entries)).toEqual([
      { kind: "group", label: "ทงคตสึราเมง", entries: [entries[0], entries[1]] },
      { kind: "group", label: "ข้าวผัด", entries: [entries[2], entries[3]] },
    ]);
  });

  it("treats an empty-string groupLabel the same as null (no group)", () => {
    const entries = [row("a", ""), row("b", "")];
    expect(groupLogEntriesByLabel(entries)).toEqual([
      { kind: "single", entry: entries[0] },
      { kind: "single", entry: entries[1] },
    ]);
  });
});
