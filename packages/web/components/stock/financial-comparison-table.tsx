import { Fragment, type ReactNode } from "react";
import type {
  FinancialComparisonSeriesColumn,
  FinancialComparisonSeriesSection,
} from "@/lib/types";
import { formatFinancialValue } from "@/components/stock/financial-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

interface FinancialComparisonTableProps {
  columns: FinancialComparisonSeriesColumn[];
  sections: FinancialComparisonSeriesSection[];
  lastColumnHeaderAction?: ReactNode;
}

function formatDeltaValue(value: number | null) {
  if (value === null) {
    return "--";
  }

  const formatted = formatFinancialValue(value);
  return value > 0 ? `+${formatted}` : formatted;
}

function formatDeltaPercent(value: number | null) {
  if (value === null) {
    return "--";
  }

  const formatted = `${Math.abs(value).toFixed(2)}%`;
  if (value > 0) {
    return `+${formatted}`;
  }

  if (value < 0) {
    return `-${formatted}`;
  }

  return "0.00%";
}

function getDeltaToneClass(value: number | null) {
  if (value === null || value === 0) {
    return "text-muted-foreground";
  }

  return value > 0 ? "text-red-600" : "text-green-600";
}

export function FinancialComparisonTable({
  columns,
  sections,
  lastColumnHeaderAction,
}: FinancialComparisonTableProps) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-20 w-[7.5rem] min-w-[7.5rem] max-w-[7.5rem] whitespace-normal break-words border-r bg-background [overflow-wrap:anywhere] sm:w-44 sm:min-w-44 sm:max-w-44">
              科目
            </TableHead>
            {columns.map((column, index) => {
              const isLastColumn = index === columns.length - 1;

              return (
                <TableHead
                  key={column.reportDate}
                  className="min-w-36 text-right"
                  title={column.reportDate}
                >
                  {isLastColumn && lastColumnHeaderAction ? (
                    <div className="flex items-center justify-around">
                      <span>{column.label}</span>
                      {lastColumnHeaderAction}
                    </div>
                  ) : (
                    <div className="flex items-center justify-end">
                      <span>{column.label}</span>
                    </div>
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sections.map((section, sectionIndex) => (
            <Fragment key={`${section.title ?? "section"}-${sectionIndex}`}>
              {section.title ? (
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableCell
                    colSpan={columns.length + 1}
                    className="font-semibold"
                  >
                    {section.title}
                  </TableCell>
                </TableRow>
              ) : null}
              {section.items.map((item) => (
                <TableRow
                  key={`${section.title ?? "section"}-${item.code}`}
                  className={item.isTotal ? "font-semibold" : undefined}
                >
                  <TableCell
                    className={cn(
                      "sticky left-0 z-10 w-[7.5rem] min-w-[7.5rem] max-w-[7.5rem] whitespace-normal break-words border-r bg-background [overflow-wrap:anywhere] sm:w-44 sm:min-w-44 sm:max-w-44",
                      item.isTotal && "font-semibold",
                    )}
                  >
                    {item.label}
                  </TableCell>
                  {item.cells.map((cell, cellIndex) => {
                    const toneClass =
                      getDeltaToneClass(cell.deltaValue) ===
                      "text-muted-foreground"
                        ? getDeltaToneClass(cell.deltaPercent)
                        : getDeltaToneClass(cell.deltaValue);

                    return (
                      <TableCell
                        key={`${item.code}-${columns[cellIndex]?.reportDate ?? cellIndex}`}
                        className="text-right align-top"
                      >
                        <div className="flex min-w-32 flex-col items-end gap-1 leading-tight">
                          <span className={cn(item.isTotal && "font-semibold")}>
                            {formatFinancialValue(cell.value)}
                          </span>
                          <span
                            className={cn(
                              "text-xs",
                              toneClass,
                              item.isTotal && "font-semibold",
                            )}
                          >
                            {formatDeltaValue(cell.deltaValue)} /{" "}
                            {formatDeltaPercent(cell.deltaPercent)}
                          </span>
                        </div>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
