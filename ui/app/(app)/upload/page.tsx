"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PageContainer, PageHeader } from "@/components/app-shell";
import { Icon } from "@/components/icon";
import { useSession } from "@/components/session";
import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import { documents, errorMessage, usage } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { useInterval } from "@/lib/hooks";
import { TERMINAL_STATUSES, type DocumentSummary, type UsageSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const ACCEPTED_EXT = /\.(pdf|jpe?g|png)$/i;

interface QueueItem {
  key: string;
  doc: DocumentSummary;
}

function validate(files: File[]): { ok: File[]; errors: string[] } {
  const errors: string[] = [];
  if (files.length > MAX_FILES) {
    return {
      ok: [],
      errors: [`You selected ${files.length} files. Upload at most ${MAX_FILES} files per batch.`],
    };
  }
  const ok: File[] = [];
  for (const f of files) {
    const typeOk = ACCEPTED_TYPES.includes(f.type) || (!f.type && ACCEPTED_EXT.test(f.name));
    if (!typeOk) {
      errors.push(`${f.name}: this type of file isn’t supported. Please use a PDF, JPG or PNG.`);
    } else if (f.size > MAX_BYTES) {
      errors.push(
        `${f.name}: this file is too large (${formatBytes(f.size)}). Files can be up to 10 MB.`,
      );
    } else if (f.size === 0) {
      errors.push(`${f.name}: this file is empty.`);
    } else {
      ok.push(f);
    }
  }
  return { ok, errors };
}

export default function UploadPage() {
  const { demoMode } = useSession();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);

  useEffect(() => {
    usage
      .summary()
      .then(setUsageSummary)
      .catch(() => undefined);
  }, []);

  const addToQueue = useCallback(
    (docs: DocumentSummary[]) =>
      setQueue((q) => [...docs.map((doc) => ({ key: doc.id, doc })), ...q]),
    [],
  );

  const upload = useCallback(
    async (files: File[]) => {
      const { ok, errors: errs } = validate(files);
      setErrors(errs);
      if (ok.length === 0) return;
      setUploading(true);
      try {
        const res = await documents.upload(ok);
        addToQueue(res.documents);
        const n = res.documents.length;
        toast.success(`Uploaded ${n} file${n === 1 ? "" : "s"}`, {
          description: "We’re reading them now. You can follow each one below.",
        });
      } catch (e) {
        setErrors((prev) => [...prev, errorMessage(e)]);
        toast.error("Couldn’t upload", { description: errorMessage(e) });
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [addToQueue],
  );

  async function uploadSamples() {
    setUploading(true);
    setErrors([]);
    try {
      const res = await documents.uploadSamples();
      addToQueue(res.documents);
      toast.success(`Added ${res.documents.length} sample invoices`, {
        description: "We’re reading them now. This takes about a minute.",
      });
    } catch (e) {
      toast.error("Couldn’t add the sample invoices", { description: errorMessage(e) });
    } finally {
      setUploading(false);
    }
  }

  // Paste files (e.g. a screenshot) anywhere on the page.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) {
        e.preventDefault();
        void upload(files);
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [upload]);

  // Poll every non-terminal document until it settles.
  const pending = queue.filter((q) => !TERMINAL_STATUSES.includes(q.doc.status));
  useInterval(
    () => {
      for (const item of pending) {
        documents
          .get(item.doc.id)
          .then((detail) =>
            setQueue((q) =>
              q.map((x) =>
                x.key === item.key
                  ? { ...x, doc: { ...x.doc, ...detail, issues: detail.issues } }
                  : x,
              ),
            ),
          )
          .catch(() => undefined);
      }
    },
    pending.length ? 2_000 : null,
  );

  const capUsed =
    usageSummary && Number(usageSummary.daily_cap_usd) > 0
      ? Math.min(
          100,
          (Number(usageSummary.today_cost_usd) / Number(usageSummary.daily_cap_usd)) * 100,
        )
      : 0;

  return (
    <PageContainer>
      <PageHeader
        title="Upload invoices"
        description="Add PDFs, scans or phone photos of your invoices. We’ll read them for you and highlight anything worth a second look."
      />
      <div className="grid grid-cols-1 gap-space-xl xl:grid-cols-3">
        <div className="flex flex-col gap-space-xl xl:col-span-2">
          <div
            className={cn(
              "flex flex-col items-center justify-center gap-space-md rounded-xl border-2 border-dashed bg-surface-container-lowest px-space-lg py-12 text-center transition-colors",
              dragging ? "border-primary-container bg-primary-fixed/40" : "border-outline-variant",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void upload(Array.from(e.dataTransfer.files));
            }}
            data-testid="dropzone"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-container-high text-primary">
              <Icon name="cloud_upload" className="text-3xl" />
            </div>
            <div>
              <p className="text-headline-md text-on-surface">
                {uploading ? "Uploading…" : "Drag and drop invoices here"}
              </p>
              <p className="mt-space-xs text-body-sm text-on-surface-variant">
                or choose them from your computer. You can also paste a screenshot (Ctrl/⌘+V).
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-space-sm">
              <Button
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                data-testid="browse"
              >
                <Icon name="folder_open" className="text-base" />
                Choose files
              </Button>
              <Button
                variant="outline"
                onClick={() => void uploadSamples()}
                disabled={uploading}
                data-testid="try-samples"
              >
                <Icon name="science" className="text-base" />
                Try with sample invoices
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="sr-only"
              onChange={(e) => void upload(Array.from(e.target.files ?? []))}
              data-testid="file-input"
            />
            <p className="font-mono text-data-mono-sm text-on-surface-variant">
              PDF, JPG or PNG &nbsp;·&nbsp; up to 10 MB each &nbsp;·&nbsp; up to 20 at a time
            </p>
          </div>

          {errors.length > 0 && (
            <div
              className="rounded-lg border-l-4 border-error bg-rose-50 p-space-md"
              role="alert"
              data-testid="upload-errors"
            >
              <p className="mb-space-xs flex items-center gap-space-xs text-body-sm font-semibold text-on-error-container">
                <Icon name="report" className="text-lg text-error" />
                Some files were not uploaded
              </p>
              <ul className="list-disc space-y-0.5 pl-6 text-body-sm text-error">
                {errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl bg-surface-container-lowest shadow-xs">
            <div className="flex items-center justify-between border-b border-surface-container px-space-lg py-space-md">
              <h2 className="text-body-base font-semibold">Your uploads</h2>
              <span className="font-mono text-data-mono-sm text-on-surface-variant">
                {pending.length > 0
                  ? `${pending.length} being read`
                  : `${queue.length} file${queue.length === 1 ? "" : "s"}`}
              </span>
            </div>
            {queue.length === 0 ? (
              <p className="px-space-lg py-space-xl text-center text-body-sm text-on-surface-variant">
                Files you upload appear here, so you can watch them being read. Not sure where to
                start? Try the sample invoices.
              </p>
            ) : (
              <ul className="divide-y divide-surface-container" data-testid="upload-queue">
                {queue.map(({ key, doc }) => {
                  const done = TERMINAL_STATUSES.includes(doc.status);
                  return (
                    <li
                      key={key}
                      className="flex flex-wrap items-center gap-space-md px-space-lg py-space-md"
                      data-testid="queue-item"
                      data-doc-id={doc.id}
                      data-status={doc.status}
                    >
                      <Icon
                        name={doc.content_type.includes("pdf") ? "picture_as_pdf" : "image"}
                        className="text-2xl text-on-surface-variant"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body-sm font-semibold text-on-surface">
                          {doc.filename}
                        </p>
                        <p className="font-mono text-data-mono-sm text-on-surface-variant">
                          {formatBytes(doc.size_bytes)}
                          {doc.invoice_number ? ` · ${doc.invoice_number}` : ""}
                          {doc.processing_ms != null && done
                            ? ` · ${(doc.processing_ms / 1000).toFixed(1)} s`
                            : ""}
                          {doc.status === "failed" && doc.error ? ` · ${doc.error}` : ""}
                        </p>
                        {!done && (
                          <div className="mt-space-xs h-1 w-full overflow-hidden rounded-full bg-surface-container-highest">
                            <div className="h-full w-2/5 animate-indeterminate rounded-full bg-primary-container" />
                          </div>
                        )}
                      </div>
                      <StatusPill status={doc.status} />
                      {done && doc.status !== "failed" && (
                        <Button
                          asChild
                          size="sm"
                          variant={doc.status === "needs_review" ? "default" : "secondary"}
                        >
                          <Link href={`/documents/${doc.id}`} data-testid="queue-review">
                            {doc.status === "needs_review" ? "Review" : "View"}
                          </Link>
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <aside className="flex flex-col gap-space-xl">
          <div className="rounded-xl bg-surface-container-lowest p-space-lg shadow-xs">
            <h2 className="mb-space-md text-body-base font-semibold">How it works</h2>
            <ol className="space-y-space-md">
              {[
                {
                  icon: "document_scanner",
                  title: "We read it",
                  text: "In seconds, we pick out the supplier, invoice number, dates, totals and every line on the invoice.",
                },
                {
                  icon: "fact_check",
                  title: "You check",
                  text: "We double-check that the totals add up, the dates make sense and the invoice isn’t a duplicate. You only look at what we highlight, and every change is saved in the history.",
                },
                {
                  icon: "ios_share",
                  title: "Send it on",
                  text: "Approve the invoice, then download it as a spreadsheet or send it to Google Sheets or another app you use.",
                },
              ].map((step, i) => (
                <li key={step.title} className="flex gap-space-md">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-container-high text-primary">
                    <Icon name={step.icon} className="text-lg" />
                  </span>
                  <div>
                    <p className="text-body-sm font-semibold text-on-surface">
                      {i + 1}. {step.title}
                    </p>
                    <p className="text-body-sm text-on-surface-variant">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {(demoMode || usageSummary?.demo_mode) && usageSummary && (
            <div
              className="rounded-xl border border-secondary-fixed-dim bg-secondary-fixed/50 p-space-lg"
              data-testid="demo-sandbox"
            >
              <h2 className="mb-space-sm flex items-center gap-space-xs text-body-base font-semibold text-on-secondary-fixed">
                <Icon name="shield" className="text-lg" />
                This is a demo
              </h2>
              <p className="text-body-sm text-on-secondary-fixed-variant">
                Uploaded files are deleted automatically after{" "}
                <strong>{usageSummary.retention_hours} hours</strong>. Please use sample invoices
                only, not real ones with personal or business details.
              </p>
              <div className="mt-space-md">
                <div className="mb-space-xs flex items-center justify-between text-body-sm">
                  <span className="text-on-secondary-fixed-variant">
                    Today&apos;s demo allowance
                  </span>
                  <span className="font-mono text-data-mono-sm font-semibold text-on-secondary-fixed">
                    {Math.round(capUsed)}% used
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-highest">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      capUsed >= 90 ? "bg-error" : "bg-primary-container",
                    )}
                    style={{ width: `${capUsed}%` }}
                  />
                </div>
                <p className="mt-space-xs text-body-sm text-on-secondary-fixed-variant">
                  {usageSummary.docs_today} invoice{usageSummary.docs_today === 1 ? "" : "s"} read
                  today. The allowance resets at midnight (UTC).
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>
    </PageContainer>
  );
}
