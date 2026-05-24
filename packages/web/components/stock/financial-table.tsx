import { Fragment } from 'react';
import type { FinancialSection, FinancialValue } from '@/lib/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface FinancialTableProps {
  sections: FinancialSection[];
}

function formatNumber(num: number): string {
  if (num >= 100000000) {
    return `${(num / 100000000).toFixed(2)} 亿`;
  }

  if (num >= 10000) {
    return `${(num / 10000).toFixed(2)} 万`;
  }

  return num.toFixed(2);
}

export function formatFinancialValue(value: FinancialValue): string {
  if (typeof value === 'string') {
    return value || '--';
  }

  if (value === null) {
    return '--';
  }

  const formatted = formatNumber(Math.abs(value));
  return value < 0 ? `-${formatted}` : formatted;
}

export function FinancialTable({ sections }: FinancialTableProps) {
  return (
    <div className="rounded-lg border">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[62%] whitespace-normal">科目</TableHead>
            <TableHead className="w-[38%] text-right">数值</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sections.map((section, sectionIndex) => (
            <Fragment key={`${section.title ?? "section"}-${sectionIndex}`}>
              {section.title ? (
                <TableRow className="bg-muted/50">
                  <TableCell
                    colSpan={2}
                    className="whitespace-normal break-words font-semibold"
                  >
                    {section.title}
                  </TableCell>
                </TableRow>
              ) : null}
              {section.items.map((item) => (
                <TableRow
                  key={`${section.title ?? "section"}-${item.code}`}
                  className={item.isTotal ? "font-semibold" : ""}
                >
                  <TableCell
                    className={cn(
                      "whitespace-normal break-words leading-relaxed",
                      item.isTotal && "font-semibold",
                    )}
                  >
                    {item.label}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "align-top text-right",
                      item.isTotal && "font-semibold",
                    )}
                  >
                    {formatFinancialValue(item.value)}
                  </TableCell>
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
