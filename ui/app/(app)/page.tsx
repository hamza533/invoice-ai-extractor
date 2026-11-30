"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
} from "@tanstack/react-table";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { PageContainer, PageHeader } from "@/components/app-shell";
import { Icon } from "@/components/icon";
import { StatCard } from "@/components/stat-card";
import { StatusPill } from "@/components/status-pill";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TabCount, Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { documents, errorMessage, exportsApi } from "@/lib/api";
import {
  docTypeLabel,
  formatDate,
  formatMoney,
  formatPct,
  primaryIssue,
  relativeTime,
  ruleLabel,
} from "@/lib/format";
import { useDebounced, useInterval, useNow } from "@/lib/hooks";
import type { DocumentList, DocumentStats, DocumentStatus, DocumentSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
type Tab = "all" | DocumentStatus;
const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "needs_review", label: "Needs review" },
  { value: "processing", label: "Reading" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "exported", label: "Exported" },
  { value: "failed", label: "Couldn’t read" },
];

const DOC_TYPE_STYLE: Record<string, string> = {
  PDF: "bg-error text-on-error",
  PNG: "bg-primary-container text-white",
  JPG: "bg-tertiary text-on-tertiary",
  FILE: "bg-outline text-white",
};

export default function DocumentsPage() {
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DocumentList | null>(null);
  const [stats, setStats] = useState<DocumentStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [busy, setBusy] = useState(false);
  const now = useNow();

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [list, s] = await Promise.all([
          documents.list(
            {
              status: tab === "all" ? undefined : tab,
              q: q || undefined,
              page,
              page_size: PAGE_SIZE,
            },
            signal,
          ),
          documents.stats(),
        ]);
        setData(list);
        setStats(s);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        toast.error("Could not load documents", { description: errorMessage(e) });
      } finally {
        setLoading(false);
      }
    },
    [tab, q, page],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  // Reset paging + selection when the filter changes.
  useEffect(() => {
    setPage(1);
    setRowSelection({});
  }, [tab, q]);

  const inFlight = data?.items.some((d) => d.status === "uploaded" || d.status === "processing");
  useInterval(() => void load(), inFlight ? 5_000 : null);

  const reparse = useCallback(
    async (id: string) => {
      try {
        await documents.reprocess(id);
        toast.success("Reading the invoice again", {
          description: "This usually takes under a minute.",
        });
        void load();
      } catch (e) {
        toast.error("Couldn't try again", { description: errorMessage(e) });
      }
    },
    [load],
  );

  const columns = useMemo<ColumnDef<DocumentSummary>[]>(
    () => [
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all on this page"
            checked={
              table.getIsAllPageRowsSelected()
                ? true
                : table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select ${row.original.filename}`}
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
          />
        ),
      },
      {
        id: "doc",
        header: "File",
        cell: ({ row }) => {
          const type = docTypeLabel(row.original.content_type, row.original.filename);
          return (
            <div
              className="relative flex h-12 w-10 items-center justify-center rounded bg-surface-container-highest text-on-surface-variant shadow-xs"
              title={row.original.filename}
            >
              <Icon name={type === "PDF" ? "picture_as_pdf" : "image"} className="text-xl" />
              <span
                className={cn(
                  "absolute right-0.5 top-0.5 rounded px-1 text-[9px] font-bold uppercase leading-tight",
                  DOC_TYPE_STYLE[type],
                )}
              >
                {type}
              </span>
            </div>
          );
        },
      },
      {
        id: "vendor",
        header: "Vendor",
        cell: ({ row }) => (
          <div className="flex min-w-[10rem] flex-col">
            <span className="font-semibold text-on-surface">
              {row.original.vendor_name ?? (
                <span className="font-normal text-on-surface-variant">{row.original.filename}</span>
              )}
            </span>
            {row.original.vendor_tax_id && (
              <span className="font-mono text-data-mono-sm text-on-surface-variant">
                {row.original.vendor_tax_id}
              </span>
            )}
          </div>
        ),
      },
      {
        id: "invoice",
        header: "Invoice #",
        cell: ({ row }) => (
          <span
            className="font-mono text-data-mono-base text-on-surface"
            data-testid="row-invoice-number"
          >
            {row.original.invoice_number ?? "–"}
          </span>
        ),
      },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-on-surface-variant">
            {formatDate(row.original.invoice_date)}
          </span>
        ),
      },
      {
        id: "total",
        header: () => <span className="block text-right">Total</span>,
        cell: ({ row }) => (
          <div className="whitespace-nowrap text-right">
            <span className="font-mono text-data-mono-base font-bold text-on-surface">
              {formatMoney(row.original.total_amount)}
            </span>
            {row.original.currency && (
              <span className="ml-1 font-mono text-data-mono-sm text-on-surface-variant">
                {row.original.currency}
              </span>
            )}
          </div>
        ),
      },
      {
        id: "review",
        header: "To check",
        cell: ({ row }) =>
          row.original.flagged_fields > 0 ? (
            <Badge>
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              {row.original.flagged_fields} field{row.original.flagged_fields === 1 ? "" : "s"}
            </Badge>
          ) : (
            <span className="text-on-surface-variant">–</span>
          ),
      },
      {
        id: "flags",
        header: "Problems",
        cell: ({ row }) => {
          if (row.original.status === "failed") {
            return (
              <Badge variant="error" title={row.original.error ?? undefined}>
                <Icon name="error" className="text-xs" />
                Couldn&apos;t read
              </Badge>
            );
          }
          const issue = primaryIssue(row.original.issues ?? []);
          if (!issue) return <span className="text-on-surface-variant">–</span>;
          const more = row.original.issues.length - 1;
          return (
            <span className="inline-flex items-center gap-space-xs" title={issue.message}>
              <Badge variant={issue.severity === "error" ? "error" : "warning"}>
                <Icon name={issue.severity === "error" ? "error" : "warning"} className="text-xs" />
                {ruleLabel(issue.rule)}
              </Badge>
              {more > 0 && (
                <span className="font-mono text-data-mono-sm text-on-surface-variant">+{more}</span>
              )}
            </span>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => <StatusPill status={row.original.status} />,
      },
      {
        id: "time",
        header: "Added",
        cell: ({ row }) => (
          <span
            className="whitespace-nowrap font-mono text-data-mono-sm text-on-surface-variant"
            title={row.original.created_at}
          >
            {relativeTime(row.original.created_at, now)}
          </span>
        ),
      },
      {
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="flex justify-end gap-space-xs">
              {d.status === "failed" && (
                <Button
                  size="sm"
                  variant="tonal"
                  onClick={() => void reparse(d.id)}
                  data-testid="row-reparse"
                  title="Read this invoice again"
                >
                  Try again
                </Button>
              )}
              {d.status === "needs_review" ? (
                <Button asChild size="sm">
                  <Link href={`/documents/${d.id}`} data-testid="row-review">
                    Review
                  </Link>
                </Button>
              ) : (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/documents/${d.id}`} data-testid="row-view">
                    View
                  </Link>
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [now, reparse],
  );

  const table = useReactTable({
    data: data?.items ?? [],
    columns,
    getRowId: (row) => row.id,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
  });

  const selectedIds = Object.keys(rowSelection).filter((k) => rowSelection[k]);
  const selectedDocs = (data?.items ?? []).filter((d) => rowSelection[d.id]);
  const exportable = selectedDocs.filter((d) => d.status === "approved" || d.status === "exported");
  const approvable = selectedDocs.filter((d) => d.status === "needs_review");

  async function approveSelected() {
    setBusy(true);
    try {
      const res = await documents.bulkApprove(approvable.map((d) => d.id));
      const approvedText = `Approved ${res.updated} document${res.updated === 1 ? "" : "s"}`;
      if (res.skipped > 0) {
        // Bulk approve only clears clean documents; the rest still need a person to look.
        const skippedText = `${res.skipped} still need${res.skipped === 1 ? "s" : ""} a quick check, because some details are highlighted. Open ${res.skipped === 1 ? "it" : "them"} to review.`;
        (res.updated > 0 ? toast.warning : toast.error)(approvedText, { description: skippedText });
      } else {
        toast.success(approvedText);
      }
      setRowSelection({});
      await load();
    } catch (e) {
      toast.error("Couldn't approve", { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function exportSelected(destination: "sheets" | "webhook") {
    setBusy(true);
    try {
      const res = await exportsApi.create(
        exportable.map((d) => d.id),
        destination,
      );
      const label = destination === "sheets" ? "Google Sheets" : "your connected app";
      const n = res.exports.length;
      toast.success(`Sending ${n} invoice${n === 1 ? "" : "s"} to ${label}`, {
        description: "You can follow progress on the Exports page.",
      });
      await load();
    } catch (e) {
      toast.error("Couldn't send", { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const counts = data?.counts;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <PageContainer>
      <PageHeader
        title="Documents"
        description="All your invoices in one place. Open the ones that need review, check the highlighted details, approve them, then export."
        actions={
          <Button asChild>
            <Link href="/upload">
              <Icon name="cloud_upload" className="text-base" />
              Upload
            </Link>
          </Button>
        }
      />

      <div
        className="grid grid-cols-1 gap-space-lg md:grid-cols-2 xl:grid-cols-4"
        data-testid="stats"
      >
        <StatCard
          label="Total documents"
          icon="description"
          value={stats?.total}
          chip={stats ? `+${stats.today} today` : undefined}
          footLabel="Couldn't be read"
          footValue={stats ? String(stats.failed) : undefined}
        />
        <StatCard
          label="Needs review"
          icon="pending_actions"
          iconClass="bg-surface-container-high text-secondary"
          value={stats?.needs_review}
          chip={stats && stats.needs_review > 0 ? "Waiting for you" : undefined}
          chipClass="bg-surface-container-highest text-secondary font-sans uppercase text-label-caps"
          footLabel="Average reading time"
          footValue={
            stats?.avg_processing_ms != null
              ? `${(stats.avg_processing_ms / 1000).toFixed(1)} s`
              : "–"
          }
        />
        <StatCard
          label="Approved"
          icon="task_alt"
          iconFilled
          iconClass="bg-surface-container-low text-primary"
          value={stats?.approved}
          chip={stats ? `${formatPct(stats.auto_cleared_pct, 0)} needed no fixes` : undefined}
          chipClass="bg-surface-container text-primary font-sans"
        />
        <StatCard
          label="Exported"
          icon="sync_saved_locally"
          iconClass="bg-surface-container-high text-primary-container"
          value={stats?.exported}
          chip="Spreadsheet or connected app"
          chipClass="bg-surface-container-low text-primary font-sans"
        />
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="px-space-lg pt-space-md lg:px-space-xl">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList aria-label="Filter by status">
              {TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value} data-testid={`tab-${t.value}`}>
                  {t.label}
                  <TabCount value={counts?.[t.value]} />
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-col items-stretch justify-between gap-space-md bg-surface-container-low p-space-lg lg:flex-row lg:items-center">
          <div className="relative max-w-lg flex-1">
            <Icon
              name="search"
              className="pointer-events-none absolute left-space-md top-2.5 text-base text-on-surface-variant"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by vendor or invoice number…"
              aria-label="Search documents"
              className="pl-9 text-body-sm"
              data-testid="search"
            />
          </div>
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-space-md rounded-lg bg-surface-container-lowest px-space-md py-1.5 shadow-xs lg:justify-end",
              selectedIds.length === 0 && "opacity-60",
            )}
            data-testid="bulk-bar"
          >
            <span className="flex items-center gap-space-xs text-body-sm font-semibold text-primary">
              <Icon name="check_circle" filled className="text-base" />
              {selectedIds.length} selected
            </span>
            <div className="flex items-center gap-space-sm">
              <Button
                size="sm"
                variant="tonal"
                disabled={busy || approvable.length === 0}
                onClick={() => void approveSelected()}
                title={
                  selectedIds.length > 0 && approvable.length === 0
                    ? "Only invoices that need review can be approved"
                    : "Approve the selected invoices in one go"
                }
                data-testid="bulk-approve"
              >
                <Icon name="done_all" className="text-base" />
                Approve selected
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    disabled={busy || exportable.length === 0}
                    data-testid="bulk-export"
                    title={
                      selectedIds.length > 0 && exportable.length === 0
                        ? "Approve invoices first, then export them"
                        : undefined
                    }
                  >
                    <Icon name="cloud_download" className="text-base" />
                    Export selected
                    <Icon name="expand_more" className="text-base" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="text-label-caps uppercase text-on-surface-variant">
                    {exportable.length} approved invoice{exportable.length === 1 ? "" : "s"}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void exportSelected("sheets")}>
                    <Icon name="table_view" className="text-base" />
                    Send to Google Sheets
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void exportSelected("webhook")}>
                    <Icon name="webhook" className="text-base" />
                    Send to connected app
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a
                      href={exportsApi.csvUrl({
                        ids: exportable.map((d) => d.id),
                        kind: "invoices",
                      })}
                      download
                    >
                      <Icon name="csv" className="text-base" />
                      Download spreadsheet (invoices)
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a
                      href={exportsApi.csvUrl({
                        ids: exportable.map((d) => d.id),
                        kind: "line_items",
                      })}
                      download
                    >
                      <Icon name="csv" className="text-base" />
                      Download spreadsheet (line items)
                    </a>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        <Table data-testid="documents-table">
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="border-t-0 hover:bg-transparent">
                {hg.headers.map((h) => (
                  <TableHead key={h.id} className={h.column.id === "select" ? "w-12" : undefined}>
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading && !data ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={columns.length}>
                    <Skeleton className="h-10 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="py-16 text-center">
                  <div className="flex flex-col items-center gap-space-sm text-on-surface-variant">
                    <Icon name="inbox" className="text-4xl" />
                    <p className="text-body-base">
                      {q || tab !== "all"
                        ? "No invoices match this search or filter."
                        : "No invoices yet."}
                    </p>
                    {!q && tab === "all" && (
                      <p className="max-w-sm text-body-sm">
                        Upload a PDF, scan or phone photo of an invoice. We&apos;ll read it for you
                        and show anything that needs a second look.
                      </p>
                    )}
                    {!q && tab === "all" && (
                      <Button asChild size="sm">
                        <Link href="/upload">Upload invoices</Link>
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() ? "selected" : undefined}
                  data-testid="document-row"
                  data-doc-id={row.original.id}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {data && data.total > 0 && (
          <div className="flex flex-col items-center justify-between gap-space-sm border-t border-surface-container px-space-lg py-space-md text-body-sm text-on-surface-variant sm:flex-row lg:px-space-xl">
            <span>
              Showing{" "}
              <span className="font-mono font-semibold text-on-surface">
                {(data.page - 1) * data.page_size + 1}–
                {Math.min(data.page * data.page_size, data.total)}
              </span>{" "}
              of <span className="font-mono font-semibold text-on-surface">{data.total}</span>
            </span>
            <div className="flex items-center gap-space-xs">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <Icon name="chevron_left" className="text-base" />
              </Button>
              <span className="px-space-sm font-mono text-data-mono-sm">
                Page {page} of {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
              >
                <Icon name="chevron_right" className="text-base" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
