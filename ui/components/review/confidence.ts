import type { Field } from "@/lib/types";

export type FieldTone = "ok" | "low" | "error";

/** emerald = at/above threshold, amber = below threshold or missing, red = named by an error issue. */
export function fieldTone(field: Field, threshold: number, errorFields: Set<string>): FieldTone {
  if (errorFields.has(field.name)) return "error";
  if (field.flagged) return "low";
  if (field.confidence !== null && field.confidence < threshold) return "low";
  return "ok";
}

type ChipField = Pick<Field, "source" | "value">;

/** A short, plain-language status for a field (no scores or engine names). */
export function confidenceText(field: ChipField, tone: FieldTone): string {
  if (field.source === "manual") return "Edited";
  if (tone === "error") return "Doesn't add up";
  if (!field.value) return "Not found";
  if (tone === "low") return "Please check";
  return "Looks good";
}

/** Tooltip explaining the status above in a sentence. */
export function confidenceHint(field: ChipField, tone: FieldTone): string {
  if (field.source === "manual") return "You entered or changed this value.";
  if (tone === "error")
    return "This doesn't match other details on the invoice. See the checks at the top.";
  if (!field.value) return "We couldn't find this on the invoice. Type it in if it's there.";
  if (tone === "low")
    return "We weren't completely sure we read this correctly. Compare it with the invoice.";
  return "We're confident we read this correctly.";
}

export const TONE_CHIP: Record<FieldTone, string> = {
  ok: "bg-emerald-50 text-emerald-700",
  low: "bg-amber-100 text-amber-800",
  error: "bg-rose-100 text-rose-800",
};

export const TONE_DOT: Record<FieldTone, string> = {
  ok: "bg-emerald-600",
  low: "bg-amber-500",
  error: "bg-rose-600",
};
