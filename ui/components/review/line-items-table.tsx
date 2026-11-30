"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useMemo } from "react";

import { Icon } from "@/components/icon";
import type { LineItemInput } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface LineRow extends LineItemInput {
  key: string;
  /** Lowest confidence across the row's cells; null for manual rows. */
  minConfidence: number | null;
}

type Editable = "description" | "quantity" | "unit_price" | "amount";

const cellInput =
  "w-full rounded border-0 bg-transparent p-0.5 text-on-surface outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container disabled:cursor-default";

export function LineItemsTable({
  rows,
  threshold,
  editable,
  onChange,
  onRemove,
  onAdd,
}: {
  rows: LineRow[];
  threshold: number;
  editable: boolean;
  onChange: (key: string, field: Editable, value: string) => void;
  onRemove: (key: string) => void;
  onAdd: () => void;
}) {
  const columns = useMemo<ColumnDef<LineRow>[]>(() => {
    const input = (field: Editable, className: string, label: string) =>
      function Cell({ row }: { row: { original: LineRow } }) {
        return (
          <input
            className={cn(cellInput, className)}
            value={row.original[field] ?? ""}
            onChange={(e) => onChange(row.original.key, field, e.target.value)}
            disabled={!editable}
            inputMode={field === "description" ? undefined : "decimal"}
            aria-label={label}
          />
        );
      };
    return [
      {
        id: "description",
        header: "Description",
        cell: input("description", "min-w-[10rem] font-sans text-body-base", "Description"),
      },
      {
        id: "quantity",
        header: () => <span className="block text-center">Qty</span>,
        cell: input("quantity", "w-14 text-center font-mono", "Quantity"),
      },
      {
        id: "unit_price",
        header: () => <span className="block text-right">Price</span>,
        cell: input("unit_price", "w-24 text-right font-mono", "Unit price"),
      },
      {
        id: "amount",
        header: () => <span className="block text-right">Amount</span>,
        cell: input("amount", "w-24 text-right font-mono font-bold", "Amount"),
      },
      {
        id: "conf",
        header: () => <span className="block text-center">Status</span>,
        cell: ({ row }) => {
          const c = row.original.minConfidence;
          if (c === null)
            return (
              <span
                className="inline-flex whitespace-nowrap rounded bg-surface-container px-1.5 py-0.5 font-sans text-[11px] font-semibold text-on-surface-variant"
                title="You added or changed this line."
              >
                Edited
              </span>
            );
          const ok = c >= threshold;
          return (
            <span
              className={cn(
                "inline-flex whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-[11px] font-semibold",
                ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
              )}
              title={
                ok
                  ? "We're confident we read this line correctly."
                  : "We weren't completely sure about this line. Compare it with the invoice."
              }
            >
              {ok ? "Looks good" : "Please check"}
            </span>
          );
        },
      },
      {
        id: "remove",
        header: () => <span className="sr-only">Remove</span>,
        cell: ({ row }) =>
          editable ? (
            <button
              type="button"
              className="p-1 text-on-surface-variant opacity-60 transition-opacity hover:text-error hover:opacity-100"
              title="Remove line item"
              aria-label="Remove line item"
              onClick={() => onRemove(row.original.key)}
            >
              <Icon name="delete" className="text-base" />
            </button>
          ) : null,
      },
    ];
  }, [editable, threshold, onChange, onRemove]);

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (r) => r.key,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-space-md">
      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-body-sm" data-testid="line-items">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr
                key={hg.id}
                className="bg-surface-container-low/50 text-label-caps uppercase text-on-surface-variant"
              >
                {hg.headers.map((h) => (
                  <th
                    key={h.id}
                    className="px-2 py-2 first:rounded-l-md first:px-3 last:rounded-r-md"
                  >
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-surface-container font-mono text-data-mono-base">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-6 text-center font-sans text-on-surface-variant"
                >
                  We didn&apos;t find any line items on this invoice.
                  {editable ? " Use “Add line item” below if you need them." : ""}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="transition-colors hover:bg-surface-container-low/40"
                  data-testid="line-item-row"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-2 py-2 first:px-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {editable && (
        <button
          type="button"
          onClick={onAdd}
          className="flex w-full items-center justify-center gap-1 rounded-lg border-2 border-dashed border-surface-container-highest py-2 text-body-sm font-semibold text-primary transition-colors hover:bg-surface-container"
          data-testid="add-line-item"
        >
          <Icon name="add" className="text-base" />
          Add line item
        </button>
      )}
    </div>
  );
}
