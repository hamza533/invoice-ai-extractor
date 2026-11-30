"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Icon } from "@/components/icon";
import {
  confidenceHint,
  confidenceText,
  fieldTone,
  TONE_CHIP,
  TONE_DOT,
  type FieldTone,
} from "@/components/review/confidence";
import { DocumentViewer } from "@/components/review/document-viewer";
import { LineItemsTable, type LineRow } from "@/components/review/line-items-table";
import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, documents, errorMessage } from "@/lib/api";
import { formatDateTime, ruleLabel } from "@/lib/format";
import { useInterval } from "@/lib/hooks";
import type { DocumentDetail, DocumentPatch, Field, LineItem, LineItemInput } from "@/lib/types";
import { cn } from "@/lib/utils";

const MONO_FIELDS = new Set(["vendor_tax_id", "invoice_number", "purchase_order"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toRows(items: LineItem[]): LineRow[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((li) => {
      const confs = Object.values(li.confidence ?? {}).filter(
        (c): c is number => typeof c === "number",
      );
      return {
        key: li.id,
        description: li.description,
        quantity: li.quantity,
        unit_price: li.unit_price,
        amount: li.amount,
        minConfidence: li.source === "manual" || confs.length === 0 ? null : Math.min(...confs),
      };
    });
}

function normaliseLines(rows: LineItemInput[]): LineItemInput[] {
  const clean = (v: string | null) => (v === null || v.trim() === "" ? null : v.trim());
  return rows.map((r) => ({
    description: clean(r.description),
    quantity: clean(r.quantity),
    unit_price: clean(r.unit_price),
    amount: clean(r.amount),
  }));
}

function initialValues(fields: Field[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.name, f.value ?? ""]));
}

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<LineRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<null | "save" | "approve" | "reject" | "reprocess">(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [historyOpen, setHistoryOpen] = useState(true);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const historyRef = useRef<HTMLDetailsElement>(null);
  const newKey = useRef(0);

  const applyDoc = useCallback((d: DocumentDetail) => {
    setDoc(d);
    setValues(initialValues(d.fields));
    setLines(toRows(d.line_items));
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        applyDoc(await documents.get(id, signal));
        setLoadError(null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setLoadError(
          e instanceof ApiError && e.status === 404
            ? "We couldn't find this invoice. It may have been deleted."
            : errorMessage(e),
        );
      }
    },
    [id, applyDoc],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const processing = doc?.status === "uploaded" || doc?.status === "processing";
  useInterval(() => void load(), processing ? 2_000 : null);

  const editable =
    !!doc && !["rejected", "exported", "uploaded", "processing"].includes(doc.status);

  const errorFields = useMemo(
    () =>
      new Set(
        (doc?.issues ?? [])
          .filter((i) => i.severity === "error" && i.field)
          .map((i) => i.field as string),
      ),
    [doc],
  );

  const flaggedNames = useMemo(
    () =>
      (doc?.fields ?? []).filter((f) => f.flagged || errorFields.has(f.name)).map((f) => f.name),
    [doc, errorFields],
  );

  const dirtyFields = useMemo(() => {
    if (!doc) return {} as Record<string, string | null>;
    const out: Record<string, string | null> = {};
    for (const f of doc.fields) {
      const v = values[f.name] ?? "";
      if (v !== (f.value ?? "")) out[f.name] = v.trim() === "" ? null : v.trim();
    }
    return out;
  }, [doc, values]);

  const linesDirty = useMemo(() => {
    if (!doc) return false;
    return (
      JSON.stringify(normaliseLines(lines)) !==
      JSON.stringify(normaliseLines(toRows(doc.line_items)))
    );
  }, [doc, lines]);

  const dirty = Object.keys(dirtyFields).length > 0 || linesDirty;

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const selectField = useCallback(
    (name: string, focus = true) => {
      setSelected(name);
      const field = doc?.fields.find((f) => f.name === name);
      if (field?.bbox && field.bbox.page !== page) setPage(field.bbox.page);
      if (focus) {
        const el = inputRefs.current[name];
        el?.focus();
        el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    },
    [doc, page],
  );

  function onFieldKeyDown(e: React.KeyboardEvent<HTMLInputElement>, name: string) {
    if (e.key !== "Tab" || e.shiftKey) return;
    const idx = flaggedNames.indexOf(name);
    if (idx === -1) return;
    const next = flaggedNames[idx + 1];
    if (next) {
      e.preventDefault();
      selectField(next);
    }
  }

  const updateLine = useCallback(
    (key: string, field: keyof LineItemInput, value: string) =>
      setLines((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r))),
    [],
  );
  const removeLine = useCallback(
    (key: string) => setLines((rows) => rows.filter((r) => r.key !== key)),
    [],
  );
  const addLine = useCallback(
    () =>
      setLines((rows) => [
        ...rows,
        {
          key: `new-${++newKey.current}`,
          description: "",
          quantity: "1",
          unit_price: "",
          amount: "",
          minConfidence: null,
        },
      ]),
    [],
  );

  async function save(): Promise<DocumentDetail | null> {
    if (!doc) return null;
    if (!dirty) return doc;
    const patch: DocumentPatch = {};
    if (Object.keys(dirtyFields).length) patch.fields = dirtyFields;
    if (linesDirty) patch.line_items = normaliseLines(lines);
    const updated = await documents.update(doc.id, patch);
    applyDoc(updated);
    return updated;
  }

  async function onSave() {
    setBusy("save");
    try {
      await save();
      toast.success("Changes saved");
    } catch (e) {
      toast.error("Couldn't save your changes", { description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  async function onApprove() {
    if (!doc) return;
    setBusy("approve");
    try {
      await save();
      await documents.approve(doc.id);
      toast.success(`Approved ${doc.invoice_number ?? doc.filename}`);
      const next = await documents.list({ status: "needs_review", page_size: 5 }).catch(() => null);
      const nextDoc = next?.items.find((d) => d.id !== doc.id);
      router.push(nextDoc ? `/documents/${nextDoc.id}` : "/");
    } catch (e) {
      toast.error("Couldn't approve", { description: errorMessage(e) });
      setBusy(null);
    }
  }

  async function onReject() {
    if (!doc) return;
    setBusy("reject");
    try {
      applyDoc(await documents.reject(doc.id, rejectReason.trim() || undefined));
      setRejectOpen(false);
      setRejectReason("");
      toast.success("Invoice rejected");
    } catch (e) {
      toast.error("Couldn't reject", { description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  async function onReprocess() {
    if (!doc) return;
    setBusy("reprocess");
    try {
      applyDoc(await documents.reprocess(doc.id));
      toast.success("Reading the invoice again", {
        description: "This page updates by itself when it's done.",
      });
    } catch (e) {
      toast.error("Couldn't try again", { description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  function openHistory() {
    setHistoryOpen(true);
    requestAnimationFrame(() =>
      historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center gap-space-md p-space-2xl text-center">
        <Icon name="error" className="text-4xl text-error" />
        <p className="text-headline-md">{loadError}</p>
        <Button asChild variant="secondary">
          <Link href="/">Back to documents</Link>
        </Button>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="grid gap-space-lg p-space-lg lg:grid-cols-2 lg:p-space-xl">
        <Skeleton className="h-[70vh]" />
        <div className="space-y-space-md">
          <Skeleton className="h-16" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  const fieldLabel = (name: string) => doc.fields.find((f) => f.name === name)?.label ?? name;
  const flaggedCount = flaggedNames.length;
  const errorCount = doc.issues.filter((i) => i.severity === "error").length;
  // Rules only run on extracted data: a failed or still-processing document hasn't been checked.
  const notChecked =
    doc.status === "failed" || doc.status === "uploaded" || doc.status === "processing";

  return (
    <div className="flex flex-col lg:h-[calc(100vh-4rem)]">
      {/* Sub-header */}
      <header className="z-30 flex shrink-0 flex-col gap-space-sm bg-surface-container-lowest px-space-lg py-space-sm shadow-sm sm:flex-row sm:items-center sm:justify-between lg:h-14 lg:px-space-xl lg:py-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-space-lg gap-y-space-xs">
          <Link
            href="/"
            className="group inline-flex items-center gap-space-xs text-body-sm text-on-surface-variant transition-colors hover:text-primary"
          >
            <Icon
              name="arrow_back"
              className="text-base transition-transform group-hover:-translate-x-0.5"
            />
            Back to Documents
          </Link>
          <span className="hidden h-3.5 w-1 rounded-full bg-surface-container-highest sm:block" />
          <div className="flex min-w-0 flex-wrap items-center gap-space-sm">
            <h1
              className="font-mono text-headline-md leading-none tracking-tight text-on-surface"
              data-testid="review-invoice-number"
            >
              {doc.invoice_number ?? doc.filename}
            </h1>
            {doc.vendor_name && (
              <span className="truncate text-body-sm font-medium text-on-surface-variant">
                {doc.vendor_name}
              </span>
            )}
            <StatusPill status={doc.status} />
          </div>
          {flaggedCount > 0 && (
            <span className="inline-flex items-center gap-space-xs rounded-full bg-surface-container px-2.5 py-1 text-label-caps text-on-surface-variant">
              <Icon name="error" className="text-sm text-amber-600" />
              {flaggedCount} of {doc.fields.length} fields need review
            </span>
          )}
        </div>
        <div className="flex items-center gap-space-sm">
          <Button
            variant="secondary"
            size="sm"
            onClick={openHistory}
            title="See who changed what, and when"
          >
            <Icon name="history_edu" className="text-base text-tertiary" />
            <span className="hidden sm:inline">History</span>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <a
              href={documents.fileUrl(doc.id)}
              target="_blank"
              rel="noopener noreferrer"
              title="Open the original file"
            >
              <Icon name="picture_as_pdf" className="text-base text-tertiary" />
              <span className="hidden sm:inline">Original file</span>
            </a>
          </Button>
        </div>
      </header>

      {processing && (
        <div className="flex items-center gap-space-sm bg-primary-fixed px-space-lg py-space-sm text-body-sm text-on-primary-fixed lg:px-space-xl">
          <Icon name="progress_activity" className="animate-spin text-base" />
          We&apos;re still reading this invoice. This page updates by itself, usually within a
          minute.
        </div>
      )}
      {doc.status === "failed" && (
        <div className="flex flex-wrap items-center justify-between gap-space-sm bg-error-container px-space-lg py-space-sm text-body-sm text-on-error-container lg:px-space-xl">
          <span className="flex items-center gap-space-xs">
            <Icon name="error" className="text-base" />
            We couldn&apos;t read this invoice.{" "}
            {doc.error ?? "Try again, or check that the file is a clear, complete invoice."}
          </span>
          <Button
            size="sm"
            variant="destructive-solid"
            onClick={() => void onReprocess()}
            disabled={busy !== null}
          >
            Try again
          </Button>
        </div>
      )}
      {doc.status === "rejected" && (
        <div
          className="flex items-center gap-space-xs bg-surface-container-high px-space-lg py-space-sm text-body-sm text-on-surface lg:px-space-xl"
          data-testid="reject-reason"
        >
          <Icon name="block" className="text-base" />
          {doc.reject_reason ? `Rejected: ${doc.reject_reason}` : "Rejected (no reason given)."}
        </div>
      )}

      {/* 50/50 split */}
      <div className="relative flex flex-col lg:flex-1 lg:flex-row lg:overflow-hidden">
        <DocumentViewer
          documentId={doc.id}
          pageCount={doc.page_count}
          page={page}
          onPageChange={setPage}
          fields={doc.fields}
          threshold={doc.threshold}
          errorFields={errorFields}
          selected={selected}
          onSelect={(name) => selectField(name)}
          status={doc.status}
        />

        <section
          aria-label="Invoice details"
          className="flex flex-col bg-surface-container-lowest shadow-sm lg:h-full lg:w-1/2 lg:overflow-hidden"
        >
          <div className="flex h-11 shrink-0 items-center justify-between gap-space-sm px-space-lg shadow-xs lg:px-space-xl">
            <div className="flex items-center gap-space-sm">
              <Icon name="schema" className="text-lg text-primary" />
              <h2 className="text-body-base font-semibold text-on-surface">What we found</h2>
            </div>
            <span className="hidden truncate text-body-sm text-on-surface-variant sm:inline">
              Click a field to see it on the invoice
            </span>
          </div>

          <div className="flex-1 space-y-space-xl bg-surface-container-low/30 p-space-lg lg:overflow-y-auto lg:p-space-xl">
            {/* Validation diagnostics */}
            <div className="space-y-space-sm" data-testid="diagnostics">
              <div className="flex items-center justify-between">
                <span className="text-label-caps uppercase tracking-wider text-on-surface-variant">
                  Checks
                </span>
                <span
                  className={cn(
                    "font-mono text-data-mono-sm font-semibold",
                    notChecked
                      ? "text-on-surface-variant"
                      : errorCount
                        ? "text-error"
                        : doc.issues.length
                          ? "text-amber-700"
                          : "text-emerald-700",
                  )}
                  data-testid="diagnostics-summary"
                >
                  {notChecked
                    ? "Not checked yet"
                    : doc.issues.length === 0
                      ? "All checks passed"
                      : `${doc.issues.length} thing${doc.issues.length === 1 ? "" : "s"} to look at`}
                </span>
              </div>
              {doc.issues.map((issue) => {
                const isError = issue.severity === "error";
                return (
                  <div
                    key={issue.id}
                    className={cn(
                      "flex items-start justify-between gap-space-md rounded-lg border-l-4 p-space-md shadow-xs",
                      isError ? "border-error bg-rose-50" : "border-amber-500 bg-amber-50",
                    )}
                    data-testid="issue-card"
                    data-severity={issue.severity}
                  >
                    <div className="flex items-start gap-space-sm">
                      <Icon
                        name={isError ? "report" : "warning"}
                        className={cn("mt-0.5 text-xl", isError ? "text-error" : "text-amber-600")}
                      />
                      <div>
                        <p
                          className={cn(
                            "text-body-sm font-semibold leading-tight",
                            isError ? "text-on-error-container" : "text-amber-900",
                          )}
                        >
                          {ruleLabel(issue.rule)}
                          {issue.field ? ` · ${fieldLabel(issue.field)}` : ""}
                        </p>
                        <p
                          className={cn(
                            "mt-0.5 text-body-sm",
                            isError ? "text-error/90" : "text-amber-800",
                          )}
                        >
                          {issue.message}
                        </p>
                      </div>
                    </div>
                    {issue.field && (
                      <button
                        type="button"
                        className={cn(
                          "shrink-0 text-body-sm font-semibold underline",
                          isError
                            ? "text-error decoration-rose-300"
                            : "text-amber-900 decoration-amber-400",
                        )}
                        onClick={() => selectField(issue.field as string)}
                      >
                        Show me
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Invoice metadata */}
            <div className="space-y-space-md rounded-xl bg-surface-container-lowest p-space-lg shadow-xs">
              <div className="flex items-center justify-between border-b border-surface-container pb-2">
                <h3 className="text-body-base font-semibold text-on-surface">Invoice details</h3>
                <span className="flex items-center gap-1.5 text-body-sm text-on-surface-variant">
                  <span className={cn("h-2 w-2 rounded-full", TONE_DOT.low)} />
                  Highlighted = please check
                </span>
              </div>
              <div className="grid grid-cols-1 gap-x-space-lg gap-y-space-md md:grid-cols-2">
                {doc.fields.map((f) => (
                  <FieldInput
                    key={f.name}
                    field={f}
                    tone={fieldTone(f, doc.threshold, errorFields)}
                    value={values[f.name] ?? ""}
                    dirty={f.name in dirtyFields}
                    selected={selected === f.name}
                    editable={editable}
                    inputRef={(el) => {
                      inputRefs.current[f.name] = el;
                    }}
                    onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
                    onFocus={() => selectField(f.name, false)}
                    onKeyDown={(e) => onFieldKeyDown(e, f.name)}
                  />
                ))}
              </div>
            </div>

            {/* Line items */}
            <div className="space-y-space-md rounded-xl bg-surface-container-lowest p-space-lg shadow-xs">
              <div className="flex items-center justify-between border-b border-surface-container pb-2">
                <div>
                  <h3 className="text-body-base font-semibold text-on-surface">Line items</h3>
                  <p className="font-mono text-data-mono-sm text-on-surface-variant">
                    {lines.length} line{lines.length === 1 ? "" : "s"}
                    {linesDirty ? " · unsaved changes" : ""}
                  </p>
                </div>
              </div>
              <LineItemsTable
                rows={lines}
                threshold={doc.threshold}
                editable={editable}
                onChange={updateLine}
                onRemove={removeLine}
                onAdd={addLine}
              />
            </div>

            {/* Edit history */}
            <details
              ref={historyRef}
              open={historyOpen}
              onToggle={(e) => setHistoryOpen((e.target as HTMLDetailsElement).open)}
              className="group scroll-mt-4 rounded-xl bg-surface-container-lowest shadow-xs"
              data-testid="edit-history"
            >
              <summary className="flex cursor-pointer select-none list-none items-center justify-between p-space-md">
                <span className="flex items-center gap-space-sm text-body-sm font-semibold text-on-surface">
                  <Icon
                    name="chevron_right"
                    className="text-lg text-tertiary transition-transform group-open:rotate-90"
                  />
                  Change history
                </span>
                <span className="font-mono text-data-mono-sm text-on-surface-variant">
                  {doc.corrections.length} change{doc.corrections.length === 1 ? "" : "s"}
                </span>
              </summary>
              <div className="space-y-space-xs border-t border-surface-container/60 px-space-md pb-space-md pt-1 font-mono text-data-mono-sm text-on-surface-variant">
                {doc.corrections.length === 0 ? (
                  <p className="py-1 font-sans text-body-sm">
                    No changes yet. Anything you edit is recorded here, with who changed it and
                    when.
                  </p>
                ) : (
                  [...doc.corrections]
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .map((c) => (
                      <div
                        key={c.id}
                        className="flex items-start gap-2 py-1"
                        data-testid="correction"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        <div className="min-w-0">
                          <p className="break-words text-on-surface">
                            <span className="font-sans font-semibold">{fieldLabel(c.field)}</span>:{" "}
                            {c.old_value ? (
                              <s className="text-slate-400">{c.old_value}</s>
                            ) : (
                              <span className="italic text-slate-400">empty</span>
                            )}{" "}
                            →{" "}
                            {c.new_value ? (
                              <strong className="text-primary">{c.new_value}</strong>
                            ) : (
                              <span className="italic text-slate-400">cleared</span>
                            )}
                          </p>
                          <p className="text-[11px] text-tertiary">
                            {c.user_email ?? "unknown user"} · {formatDateTime(c.created_at)}
                          </p>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </details>
          </div>
        </section>
      </div>

      {/* Sticky footer */}
      <footer className="sticky bottom-0 z-30 flex shrink-0 flex-col gap-space-sm border-t border-surface-container bg-surface-container-lowest px-space-lg py-space-sm shadow-lg sm:flex-row sm:items-center sm:justify-between lg:h-16 lg:px-space-xl lg:py-0">
        <div className="hidden items-center gap-2 rounded-lg bg-surface-container-low px-3 py-1.5 text-body-sm text-on-surface-variant md:flex">
          <Icon name="lightbulb" className="text-base text-amber-500" />
          <span>
            Tip: press{" "}
            <kbd className="rounded bg-surface-container-highest px-1.5 py-0.5 font-mono text-[11px] text-on-surface">
              Tab
            </kbd>{" "}
            to move to the next field that needs review
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-space-sm">
          <Button
            variant="destructive"
            size="lg"
            onClick={() => setRejectOpen(true)}
            disabled={!editable || busy !== null}
            data-testid="reject-button"
          >
            <Icon name="close" className="text-base" />
            Reject
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => void onSave()}
            disabled={!editable || !dirty || busy !== null}
            data-testid="save-button"
          >
            {busy === "save" ? "Saving…" : "Save"}
          </Button>
          <Button
            size="lg"
            onClick={() => void onApprove()}
            disabled={!editable || doc.status !== "needs_review" || busy !== null}
            data-testid="approve-button"
            className="shadow-md"
          >
            <Icon name="check" className="text-base font-bold" />
            {busy === "approve" ? "Approving…" : "Approve & next"}
          </Button>
        </div>
      </footer>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this invoice?</DialogTitle>
            <DialogDescription>
              Rejected invoices won&apos;t be exported and can&apos;t be edited afterwards. Use this
              for files that aren&apos;t invoices, or duplicates.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-space-xs">
            <label
              htmlFor="reject-reason"
              className="text-label-caps uppercase text-on-surface-variant"
            >
              Reason (optional)
            </label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Not an invoice, duplicate of INV-1043…"
              maxLength={500}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive-solid"
              onClick={() => void onReject()}
              disabled={busy !== null}
              data-testid="reject-confirm"
            >
              {busy === "reject" ? "Rejecting…" : "Reject invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const INPUT_TONE: Record<FieldTone, string> = {
  ok: "bg-surface-container-lowest shadow-xs focus:ring-2 focus:ring-primary-container",
  low: "bg-amber-50/60 font-bold text-amber-950 ring-2 ring-amber-500 shadow-sm",
  error: "bg-rose-50/60 font-bold text-rose-900 ring-2 ring-rose-400 shadow-sm",
};

function FieldInput({
  field,
  tone,
  value,
  dirty,
  selected,
  editable,
  inputRef,
  onChange,
  onFocus,
  onKeyDown,
}: {
  field: Field;
  tone: FieldTone;
  value: string;
  dirty: boolean;
  selected: boolean;
  editable: boolean;
  inputRef: (el: HTMLInputElement | null) => void;
  onChange: (v: string) => void;
  onFocus: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const flaggedUi = tone !== "ok";
  const mono = field.kind === "amount" || field.kind === "currency" || MONO_FIELDS.has(field.name);
  // A date input cannot show an unparseable value, so fall back to text in that case.
  const type = field.kind === "date" && (value === "" || DATE_RE.test(value)) ? "date" : "text";
  const id = `field-${field.name}`;
  // An optional field the invoice simply doesn't have is fine: show it neutral, not green.
  const blankOptional = tone === "ok" && !field.value && field.source !== "manual";
  const chipText = dirty ? "Edited" : confidenceText(field, tone);
  const chipHint = dirty
    ? "You changed this value. Save or approve to keep it."
    : confidenceHint(field, tone);

  return (
    <div
      className={cn(
        "space-y-1 rounded-lg",
        selected && "outline outline-2 outline-offset-4 outline-primary-container/40",
      )}
      data-testid={`field-${field.name}`}
      data-flagged={flaggedUi ? "true" : "false"}
      data-kind={field.kind}
    >
      <div className="flex items-center justify-between gap-space-sm">
        <label
          htmlFor={id}
          className={cn(
            "flex items-center gap-1 text-label-caps uppercase",
            tone === "ok" && "text-on-surface-variant",
            tone === "low" && "font-semibold text-amber-900",
            tone === "error" && "font-semibold text-rose-800",
          )}
        >
          {field.label}
          {field.required && (
            <span aria-hidden className="text-on-surface-variant/60">
              *
            </span>
          )}
          {flaggedUi && <span className={cn("h-2 w-2 rounded-full", TONE_DOT[tone])} />}
        </label>
        <span
          className={cn(
            "inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium",
            dirty
              ? "bg-primary-fixed text-on-primary-fixed"
              : blankOptional
                ? "bg-surface-container text-on-surface-variant"
                : TONE_CHIP[tone],
          )}
          title={chipHint}
          data-testid="confidence-chip"
        >
          {tone === "ok" && !dirty && !blankOptional && (
            <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT.ok)} />
          )}
          {chipText}
        </span>
      </div>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          type={type}
          value={value}
          onChange={(e) =>
            onChange(field.kind === "currency" ? e.target.value.toUpperCase() : e.target.value)
          }
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          disabled={!editable}
          maxLength={field.kind === "currency" ? 3 : undefined}
          inputMode={field.kind === "amount" ? "decimal" : undefined}
          placeholder={
            field.kind === "currency" ? "USD" : field.kind === "amount" ? "0.00" : undefined
          }
          aria-invalid={tone === "error" || undefined}
          className={cn(
            "h-9 w-full rounded-lg px-space-md text-on-surface outline-none transition-all disabled:cursor-not-allowed disabled:opacity-70",
            mono ? "font-mono text-data-mono-base" : "text-body-base",
            field.name === "invoice_number" && "font-semibold",
            INPUT_TONE[tone],
            flaggedUi && "pr-8",
          )}
          data-testid={`field-input-${field.name}`}
        />
        {flaggedUi && (
          <Icon
            name={tone === "error" ? "warning" : "flag"}
            className={cn(
              "pointer-events-none absolute right-2.5 top-2.5 text-base",
              tone === "error" ? "text-rose-600" : "text-amber-600",
            )}
          />
        )}
      </div>
    </div>
  );
}
