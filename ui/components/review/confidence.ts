import { sourceLabel } from "@/lib/format";
import type { Field } from "@/lib/types";

export type FieldTone = "ok" | "low" | "error";

/** emerald = at/above threshold, amber = below threshold or missing, red = named by an error issue. */
export function fieldTone(field: Field, threshold: number, errorFields: Set<string>): FieldTone {
  if (errorFields.has(field.name)) return "error";
  if (field.flagged) return "low";
  if (field.confidence !== null && field.confidence < threshold) return "low";
  return "ok";
}

export function confidenceText(field: Pick<Field, "confidence" | "source" | "value">): string {
  if (field.source === "manual") return "Manual";
  if (field.confidence === null || field.confidence === undefined) {
    return field.value ? sourceLabel(field.source) || "–" : "Missing";
  }
  const pct = Math.round(field.confidence * 100);
  const src = sourceLabel(field.source);
  return src ? `${pct}% ${src}` : `${pct}%`;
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
