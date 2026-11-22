import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  icon,
  iconClass = "bg-surface-container text-on-surface-variant",
  iconFilled,
  value,
  chip,
  chipClass = "bg-surface-container-low text-tertiary",
  footLabel,
  footValue,
}: {
  label: string;
  icon: string;
  iconClass?: string;
  iconFilled?: boolean;
  value: React.ReactNode | undefined;
  chip?: string;
  chipClass?: string;
  footLabel?: string;
  footValue?: string;
}) {
  return (
    <div className="flex flex-col justify-between rounded-xl bg-surface-container-lowest p-space-lg shadow-sm">
      <div className="mb-space-sm flex items-center justify-between">
        <span className="text-label-caps uppercase tracking-wider text-on-surface-variant">
          {label}
        </span>
        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg", iconClass)}>
          <Icon name={icon} filled={iconFilled} className="text-lg" />
        </div>
      </div>
      <div className="flex flex-wrap items-baseline gap-space-sm">
        {value === undefined ? (
          <Skeleton className="h-9 w-16" />
        ) : (
          <span className="text-headline-xl tracking-tight text-on-surface">{value}</span>
        )}
        {chip && (
          <span
            className={cn(
              "rounded px-space-xs py-0.5 font-mono text-data-mono-sm font-medium",
              chipClass,
            )}
          >
            {chip}
          </span>
        )}
      </div>
      {footLabel && (
        <div className="mt-space-sm flex items-center justify-between pt-space-xs text-body-sm text-on-surface-variant">
          <span>{footLabel}</span>
          <span className="font-mono text-data-mono-sm font-semibold text-on-surface">
            {footValue ?? "–"}
          </span>
        </div>
      )}
    </div>
  );
}
