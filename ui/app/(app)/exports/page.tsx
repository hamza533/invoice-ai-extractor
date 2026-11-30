"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { PageContainer, PageHeader } from "@/components/app-shell";
import { Icon } from "@/components/icon";
import { useSession } from "@/components/session";
import { StatCard } from "@/components/stat-card";
import { ExportStatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { documents, errorMessage, exportsApi, settingsApi } from "@/lib/api";
import { formatDateTime, formatPct } from "@/lib/format";
import { useInterval } from "@/lib/hooks";
import type { ExportDestination, ExportList, ExportRecord, Settings } from "@/lib/types";

const PAGE_SIZE = 20;
type DestTab = "all" | ExportDestination;
const DEST_LABEL: Record<ExportDestination, string> = {
  sheets: "Google Sheets",
  webhook: "Connected app",
  csv: "Spreadsheet download",
};

/** Plain-language outcome for an export row (raw delivery details stay out of the UI). */
function exportNote(rec: ExportRecord): string {
  if (rec.status === "queued") return "On its way…";
  if (rec.status === "skipped") return "Already sent earlier, so it wasn’t sent twice.";
  if (rec.status === "failed")
    return rec.destination === "sheets"
      ? "Couldn’t add it to the sheet. Check the Google Sheets connection, then try again."
      : "Your app didn’t accept it. Check the app’s address in Settings, then try again.";
  if (rec.destination === "csv") return "Downloaded";
  if (rec.destination === "sheets") return "Added to your Google Sheet";
  return "Delivered to your app";
}
const DEST_ICON: Record<ExportDestination, string> = {
  sheets: "table_view",
  webhook: "webhook",
  csv: "csv",
};

function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 1 ? "/…" : "";
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return url.length > 12 ? `${url.slice(0, 12)}…` : url;
  }
}

function DestinationCard({
  icon,
  title,
  status,
  children,
}: {
  icon: string;
  title: string;
  status: { ok: boolean; label: string };
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-space-md rounded-xl bg-surface-container-lowest p-space-lg shadow-sm">
      <div className="flex items-start justify-between gap-space-sm">
        <div className="flex items-center gap-space-sm">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-high text-primary">
            <Icon name={icon} className="text-xl" />
          </span>
          <h2 className="text-body-base font-semibold text-on-surface">{title}</h2>
        </div>
        <span
          className={
            status.ok
              ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-label-caps uppercase text-emerald-800"
              : "inline-flex items-center gap-1 rounded-full bg-surface-container px-2 py-0.5 text-label-caps uppercase text-on-surface-variant"
          }
        >
          <span
            className={
              status.ok
                ? "h-1.5 w-1.5 rounded-full bg-emerald-500"
                : "h-1.5 w-1.5 rounded-full bg-outline"
            }
          />
          {status.label}
        </span>
      </div>
      {children}
    </div>
  );
}

export default function ExportsPage() {
  const { isAdmin } = useSession();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tab, setTab] = useState<DestTab>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ExportList | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    settingsApi
      .get()
      .then(setSettings)
      .catch((e) =>
        toast.error("Couldn’t load your export options", { description: errorMessage(e) }),
      );
  }, []);

  const load = useCallback(async () => {
    try {
      setData(
        await exportsApi.list({
          destination: tab === "all" ? undefined : tab,
          page,
          page_size: PAGE_SIZE,
        }),
      );
    } catch (e) {
      toast.error("Couldn’t load the export history", { description: errorMessage(e) });
    } finally {
      setLoading(false);
    }
  }, [tab, page]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);
  useEffect(() => setPage(1), [tab]);

  const anyQueued = data?.items.some((e) => e.status === "queued");
  useInterval(() => void load(), anyQueued ? 5_000 : null);

  async function exportAllApproved(destination: "sheets" | "webhook") {
    setBusy(destination);
    try {
      const list = await documents.list({ status: "approved", page_size: 100 });
      if (list.items.length === 0) {
        toast.info("Nothing to send yet", {
          description: "Approve some invoices first. Only approved invoices can be exported.",
        });
        return;
      }
      const res = await exportsApi.create(
        list.items.map((d) => d.id),
        destination,
      );
      const n = res.exports.length;
      const where = destination === "sheets" ? "Google Sheets" : "your connected app";
      toast.success(`Sending ${n} invoice${n === 1 ? "" : "s"} to ${where}`, {
        description: "The history below shows when each one arrives.",
      });
      if (list.total > list.items.length) {
        toast.info(
          `Sent the first ${list.items.length} of ${list.total}. Click the button again to send the rest.`,
        );
      }
      await load();
    } catch (e) {
      toast.error("Couldn’t send", { description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  async function testWebhook() {
    setBusy("test");
    try {
      const res = await exportsApi.testWebhook();
      if (res.ok) toast.success("Test sent", { description: "Your connected app received it." });
      else
        toast.error("The test didn’t go through", {
          description:
            "Your app didn’t accept it. Check the app’s address in Settings and try again.",
        });
    } catch (e) {
      toast.error("The test didn’t go through", { description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  const retry = useCallback(
    async (rec: ExportRecord) => {
      try {
        await exportsApi.retry(rec.id);
        toast.success("Trying again", { description: "The history updates when it arrives." });
        await load();
      } catch (e) {
        toast.error("Couldn’t try again", { description: errorMessage(e) });
      }
    },
    [load],
  );

  const columns = useMemo<ColumnDef<ExportRecord>[]>(
    () => [
      {
        id: "document",
        header: "Invoice",
        cell: ({ row }) => (
          <Link
            href={`/documents/${row.original.document_id}`}
            className="flex min-w-[10rem] flex-col hover:underline"
          >
            <span className="font-mono text-data-mono-base text-on-surface">
              {row.original.invoice_number ?? "–"}
            </span>
            <span className="truncate text-body-sm text-on-surface-variant">
              {row.original.document_filename}
            </span>
          </Link>
        ),
      },
      {
        id: "destination",
        header: "Sent to",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-space-xs whitespace-nowrap">
            <Icon
              name={DEST_ICON[row.original.destination]}
              className="text-base text-on-surface-variant"
            />
            {DEST_LABEL[row.original.destination] ?? row.original.destination}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => <ExportStatusPill status={row.original.status} />,
      },
      {
        id: "attempts",
        header: "Tries",
        cell: ({ row }) => (
          <span className="font-mono text-data-mono-sm">{row.original.attempts}</span>
        ),
      },
      {
        id: "detail",
        header: "Notes",
        cell: ({ row }) => (
          <span
            className="line-clamp-2 max-w-xs text-body-sm text-on-surface-variant"
            title={isAdmin && row.original.detail ? row.original.detail : undefined}
          >
            {exportNote(row.original)}
          </span>
        ),
      },
      {
        id: "by",
        header: "By",
        cell: ({ row }) => (
          <span className="text-body-sm text-on-surface-variant">
            {row.original.created_by ?? "–"}
          </span>
        ),
      },
      {
        id: "time",
        header: "When",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-data-mono-sm text-on-surface-variant">
            {formatDateTime(row.original.updated_at)}
          </span>
        ),
      },
      {
        id: "action",
        header: () => <span className="sr-only">Action</span>,
        cell: ({ row }) =>
          row.original.status === "failed" ? (
            <Button
              size="sm"
              variant="tonal"
              onClick={() => void retry(row.original)}
              data-testid="export-retry"
            >
              <Icon name="refresh" className="text-base" />
              Try again
            </Button>
          ) : null,
      },
    ],
    [retry, isAdmin],
  );

  const table = useReactTable({
    data: data?.items ?? [],
    columns,
    getRowId: (r) => r.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const sheetsOk = settings?.integrations.sheets ?? false;
  const webhookOk = settings?.integrations.webhook ?? false;

  return (
    <PageContainer>
      <PageHeader
        title="Exports"
        description="Once invoices are approved, send them to Google Sheets or another app you use, or download them as a spreadsheet."
      />

      <div className="grid grid-cols-1 gap-space-lg lg:grid-cols-3">
        <DestinationCard
          icon="table_view"
          title="Google Sheets"
          status={{ ok: sheetsOk, label: sheetsOk ? "Connected" : "Not set up" }}
        >
          <p className="text-body-sm text-on-surface-variant">
            {sheetsOk ? (
              <>
                Adds each approved invoice to your Google Sheet: one row per invoice, plus its line
                items on a second tab. Invoices already in the sheet aren’t added twice.
              </>
            ) : (
              <>
                Not set up yet. Ask whoever manages InvoiceAI for your team to connect a Google
                Sheet. Until then, use the spreadsheet download.
              </>
            )}
          </p>
          <Button
            className="mt-auto"
            disabled={!sheetsOk || busy !== null}
            onClick={() => void exportAllApproved("sheets")}
            data-testid="export-sheets"
          >
            <Icon name="upload" className="text-base" />
            {busy === "sheets" ? "Sending…" : "Send all approved"}
          </Button>
        </DestinationCard>

        <DestinationCard
          icon="csv"
          title="Spreadsheet download"
          status={{ ok: true, label: "Ready" }}
        >
          <p className="text-body-sm text-on-surface-variant">
            Download all approved invoices as a CSV file that opens in Excel, Google Sheets or
            Numbers. Choose one row per invoice, or one row per line item.
          </p>
          <div className="mt-auto flex flex-wrap gap-space-sm">
            <Button asChild>
              <a href={exportsApi.csvUrl({ kind: "invoices" })} download data-testid="csv-invoices">
                <Icon name="download" className="text-base" />
                Invoices
              </a>
            </Button>
            <Button asChild variant="outline">
              <a
                href={exportsApi.csvUrl({ kind: "line_items" })}
                download
                data-testid="csv-line-items"
              >
                <Icon name="download" className="text-base" />
                Line items
              </a>
            </Button>
          </div>
        </DestinationCard>

        <DestinationCard
          icon="webhook"
          title="Connected app"
          status={{ ok: webhookOk, label: webhookOk ? "Connected" : "Not set up" }}
        >
          <p className="text-body-sm text-on-surface-variant">
            {webhookOk && settings?.webhook_url ? (
              <>
                Sends each approved invoice to your app at{" "}
                <span className="break-all font-mono text-data-mono-sm text-on-surface">
                  {maskUrl(settings.webhook_url)}
                </span>
                . If the app is busy, we keep trying for you.
              </>
            ) : (
              <>
                Not set up yet.{" "}
                {isAdmin
                  ? "Add your app’s address in Settings to send invoices to it automatically."
                  : "Ask an administrator to connect your app in Settings."}
              </>
            )}
          </p>
          <div className="mt-auto flex flex-wrap gap-space-sm">
            <Button
              disabled={!webhookOk || busy !== null}
              onClick={() => void exportAllApproved("webhook")}
              data-testid="export-webhook"
            >
              <Icon name="send" className="text-base" />
              {busy === "webhook" ? "Sending…" : "Send all approved"}
            </Button>
            {isAdmin && (
              <Button
                variant="outline"
                disabled={!webhookOk || busy !== null}
                onClick={() => void testWebhook()}
                data-testid="test-webhook"
              >
                {busy === "test" ? "Sending…" : "Send a test"}
              </Button>
            )}
          </div>
        </DestinationCard>
      </div>

      <div className="grid grid-cols-1 gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total sent" icon="ios_share" value={data?.stats.total} />
        <StatCard
          label="Delivered"
          icon="task_alt"
          iconFilled
          iconClass="bg-emerald-50 text-emerald-700"
          value={data?.stats.sent}
        />
        <StatCard
          label="Didn’t go through"
          icon="error"
          iconClass="bg-error-container text-error"
          value={data?.stats.failed}
        />
        <StatCard
          label="Success rate"
          icon="percent"
          iconClass="bg-surface-container-low text-primary"
          value={
            data
              ? formatPct(
                  data.stats.success_rate <= 1
                    ? data.stats.success_rate * 100
                    : data.stats.success_rate,
                  1,
                )
              : undefined
          }
        />
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-space-sm px-space-lg pt-space-md lg:px-space-xl">
          <h2 className="text-body-base font-semibold">Export history</h2>
          <Tabs value={tab} onValueChange={(v) => setTab(v as DestTab)}>
            <TabsList aria-label="Filter by destination">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="sheets">Google Sheets</TabsTrigger>
              <TabsTrigger value="csv">Downloads</TabsTrigger>
              <TabsTrigger value="webhook">Connected app</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <Table className="mt-space-sm" data-testid="exports-table">
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((h) => (
                  <TableHead key={h.id}>
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading && !data ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={columns.length}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={columns.length}
                  className="py-12 text-center text-on-surface-variant"
                >
                  Nothing sent yet. Approve invoices, then send or download them using the options
                  above.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-testid="export-row">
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
        {data && data.total > data.page_size && (
          <div className="flex items-center justify-end gap-space-xs border-t border-surface-container px-space-lg py-space-md">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              aria-label="Previous page"
            >
              <Icon name="chevron_left" className="text-base" />
            </Button>
            <span className="px-space-sm font-mono text-data-mono-sm text-on-surface-variant">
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
        )}
      </div>
    </PageContainer>
  );
}
