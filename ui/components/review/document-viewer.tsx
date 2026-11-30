"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon";
import { confidenceText, fieldTone, type FieldTone } from "@/components/review/confidence";
import { documents } from "@/lib/api";
import type { Field } from "@/lib/types";
import { cn } from "@/lib/utils";

const BASE_WIDTH = 680;
// Low enough that "Fit width" can fit a page on a phone (~390 px wide needs ~50%).
const MIN_ZOOM = 30;
const MAX_ZOOM = 180;

const BOX_STYLE: Record<FieldTone, string> = {
  ok: "bg-emerald-500/15 ring-1 ring-emerald-500",
  low: "bg-amber-500/20 ring-2 ring-amber-500",
  error: "bg-rose-500/15 border-2 border-dashed border-rose-500",
};

const TIP_DOT: Record<FieldTone, string> = {
  ok: "bg-emerald-400",
  low: "bg-amber-400",
  error: "bg-rose-400",
};

export function DocumentViewer({
  documentId,
  pageCount,
  page,
  onPageChange,
  fields,
  threshold,
  errorFields,
  selected,
  onSelect,
  status,
}: {
  documentId: string;
  pageCount: number;
  page: number;
  onPageChange: (page: number) => void;
  fields: Field[];
  threshold: number;
  errorFields: Set<string>;
  selected: string | null;
  onSelect: (name: string) => void;
  status: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [imgError, setImgError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const fitWidth = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const available = el.clientWidth - 48;
    const z = Math.round((available / BASE_WIDTH) * 100);
    setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)));
  }, []);

  useLayoutEffect(() => {
    fitWidth();
  }, [fitWidth]);

  useEffect(() => {
    setImgError(false);
    setLoaded(false);
  }, [page, documentId]);

  // Bring the selected field's box into view.
  useEffect(() => {
    if (!selected) return;
    const box = containerRef.current?.querySelector<HTMLElement>(`[data-bbox="${selected}"]`);
    box?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [selected, page, zoom]);

  const boxes = fields.filter((f) => f.bbox && f.bbox.page === page);
  const width = Math.round((BASE_WIDTH * zoom) / 100);
  const pages = Math.max(1, pageCount || 1);

  return (
    <section
      aria-label="Original invoice preview"
      className="relative flex h-[60vh] flex-col overflow-hidden bg-surface-container-low/60 lg:h-full lg:w-1/2"
    >
      <div className="z-20 flex h-11 shrink-0 select-none items-center justify-between gap-space-sm bg-surface-container-lowest/80 px-space-lg shadow-xs backdrop-blur">
        <div className="flex items-center gap-space-sm">
          <div className="flex items-center rounded-lg bg-surface-container-low p-0.5">
            <button
              type="button"
              className="rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container-lowest hover:text-on-surface disabled:opacity-40"
              title="Zoom out"
              aria-label="Zoom out"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 10))}
            >
              <Icon name="remove" className="text-base" />
            </button>
            <span
              className="w-12 px-2 text-center font-mono text-data-mono-sm text-on-surface"
              aria-live="polite"
            >
              {zoom}%
            </span>
            <button
              type="button"
              className="rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container-lowest hover:text-on-surface disabled:opacity-40"
              title="Zoom in"
              aria-label="Zoom in"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 10))}
            >
              <Icon name="add" className="text-base" />
            </button>
          </div>
          <button
            type="button"
            onClick={fitWidth}
            title="Fit width"
            aria-label="Fit width"
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-body-sm text-on-surface-variant transition-colors hover:bg-surface-container"
          >
            <Icon name="fit_screen" className="text-sm" />
            <span className="hidden sm:inline">Fit width</span>
          </button>
        </div>
        <div className="flex items-center gap-1 text-body-sm text-on-surface-variant">
          <button
            type="button"
            className="rounded-lg p-1 hover:bg-surface-container hover:text-on-surface disabled:opacity-40"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <Icon name="chevron_left" className="text-base" />
          </button>
          <span className="font-mono text-data-mono-sm font-semibold text-on-surface">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            className="rounded-lg p-1 hover:bg-surface-container hover:text-on-surface disabled:opacity-40"
            aria-label="Next page"
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
          >
            <Icon name="chevron_right" className="text-base" />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex flex-1 items-start overflow-auto bg-slate-200/50 p-space-xl"
      >
        {imgError ? (
          <div className="mt-16 flex flex-col items-center gap-space-sm text-center text-on-surface-variant">
            <Icon name="hide_image" className="text-4xl" />
            <p className="text-body-sm">
              {status === "uploaded" || status === "processing"
                ? "The preview appears as soon as we've finished reading this invoice."
                : "We couldn't show a preview of this page. Use “Original file” at the top to open it."}
            </p>
          </div>
        ) : (
          <div
            className="relative mx-auto shrink-0 bg-white shadow-xl"
            style={{ width }}
            data-testid="page-canvas"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated API image, not optimisable */}
            <img
              key={`${documentId}-${page}`}
              src={documents.pageUrl(documentId, page)}
              alt={`Page ${page} of the original invoice`}
              className="block h-auto w-full select-none"
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => setImgError(true)}
            />
            {loaded &&
              boxes.map((f) => {
                const b = f.bbox!;
                const tone = fieldTone(f, threshold, errorFields);
                const isSel = selected === f.name;
                return (
                  <button
                    key={f.name}
                    type="button"
                    data-bbox={f.name}
                    data-testid={`bbox-${f.name}`}
                    aria-label={`${f.label}: ${f.value ?? "not found"}`}
                    onClick={() => onSelect(f.name)}
                    className={cn(
                      "absolute rounded-sm transition-shadow focus-visible:outline-none",
                      BOX_STYLE[tone],
                      isSel && "z-10 shadow-[0_0_0_3px_rgba(37,99,235,0.35)]",
                    )}
                    style={{
                      left: `${b.x * 100}%`,
                      top: `${b.y * 100}%`,
                      width: `${b.w * 100}%`,
                      height: `${b.h * 100}%`,
                    }}
                  >
                    {isSel && (
                      <span className="pointer-events-none absolute -top-7 left-0 z-20 flex items-center gap-1.5 whitespace-nowrap rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-medium tracking-tight text-white shadow-md">
                        <span className={cn("h-1.5 w-1.5 rounded-full", TIP_DOT[tone])} />
                        {f.label} — {confidenceText(f, tone)}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        )}
      </div>
    </section>
  );
}
