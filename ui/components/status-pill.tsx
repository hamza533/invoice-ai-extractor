import { STATUS_LABELS } from "@/lib/format";
import type { DocumentStatus, ExportStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const DOC_STYLES: Record<DocumentStatus, { pill: string; dot: string; pulse?: boolean }> = {
  uploaded: {
    pill: "bg-surface-container text-on-surface-variant",
    dot: "bg-outline",
    pulse: true,
  },
  processing: { pill: "bg-primary-fixed text-on-primary-fixed", dot: "bg-primary", pulse: true },
  needs_review: { pill: "bg-amber-50 text-amber-900", dot: "bg-amber-500", pulse: true },
  approved: { pill: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  rejected: { pill: "bg-surface-container-high text-on-surface-variant", dot: "bg-tertiary" },
  exported: { pill: "bg-secondary-fixed text-on-secondary-fixed", dot: "bg-secondary" },
  failed: { pill: "bg-error-container text-on-error-container", dot: "bg-error" },
};

export function StatusPill({ status, className }: { status: DocumentStatus; className?: string }) {
  const s = DOC_STYLES[status] ?? DOC_STYLES.uploaded;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-space-sm py-0.5 text-label-caps uppercase",
        s.pill,
        className,
      )}
      data-testid="status-pill"
      data-status={status}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", s.dot, s.pulse && "animate-pulse")} />
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

const EXPORT_STYLES: Record<ExportStatus, { pill: string; dot: string; label: string }> = {
  queued: { pill: "bg-primary-fixed text-on-primary-fixed", dot: "bg-primary", label: "Sending" },
  sent: { pill: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-500", label: "Delivered" },
  failed: {
    pill: "bg-error-container text-on-error-container",
    dot: "bg-error",
    label: "Not delivered",
  },
  skipped: {
    pill: "bg-surface-container text-on-surface-variant",
    dot: "bg-outline",
    label: "Already sent",
  },
};

export function ExportStatusPill({ status }: { status: ExportStatus }) {
  const s = EXPORT_STYLES[status] ?? EXPORT_STYLES.queued;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-space-sm py-0.5 text-label-caps uppercase",
        s.pill,
      )}
      data-testid="export-status"
      data-status={status}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}
