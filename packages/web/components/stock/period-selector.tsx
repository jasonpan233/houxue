"use client";

import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { FinancialPeriodOption } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import useIsDesktop from "@/hooks/useIsDesktop";

interface PeriodSelectorProps {
  value: string;
  onValueChange: (value: string) => void;
  periodOptions: FinancialPeriodOption[];
  onLoadMore: () => void;
  hasMorePeriods: boolean;
  emptyMessage?: string;
  headerAction?: ReactNode;
}

function getPeriodTone(periodKind: FinancialPeriodOption["periodKind"]) {
  switch (periodKind) {
    case "annual":
      return "bg-blue-500";
    case "interim":
      return "bg-amber-500";
    default:
      return "bg-green-500";
  }
}

interface PeriodOptionListProps {
  value: string;
  periodOptions: FinancialPeriodOption[];
  onSelect: (value: string) => void;
  onLoadMore: () => void;
  hasMorePeriods: boolean;
}

function PeriodOptionList({
  value,
  periodOptions,
  onSelect,
  onLoadMore,
  hasMorePeriods,
}: PeriodOptionListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const groupedByFiscalYear = Array.from(
    periodOptions
      .reduce(
        (groups, option) => {
          const groupKey = `${option.fiscalYearDisplayYear}:${option.fiscalYearEndMd}`;
          const existingGroup = groups.get(groupKey);

          if (existingGroup) {
            existingGroup.options.push(option);
            return groups;
          }

          groups.set(groupKey, {
            key: groupKey,
            label: option.fiscalYearLabel,
            fiscalYearDisplayYear: option.fiscalYearDisplayYear,
            options: [option],
          });
          return groups;
        },
        new Map<
          string,
          {
            key: string;
            label: string;
            fiscalYearDisplayYear: number;
            options: FinancialPeriodOption[];
          }
        >(),
      )
      .values(),
  )
    .map((group) => ({
      ...group,
      options: [...group.options].sort(
        (left, right) =>
          right.periodOrder - left.periodOrder ||
          right.reportDate.localeCompare(left.reportDate),
      ),
    }))
    .sort(
      (left, right) => right.fiscalYearDisplayYear - left.fiscalYearDisplayYear,
    );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMorePeriods) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore();
        }
      },
      { root: scrollRef.current, rootMargin: "200px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMorePeriods, onLoadMore, periodOptions.length]);

  return (
    <div
      ref={scrollRef}
      className="max-h-[58vh] overflow-y-auto pr-1 md:max-h-[460px]"
    >
      <div className="space-y-4">
        {groupedByFiscalYear.map((group) => (
          <div key={group.key} className="space-y-1.5">
            <div className="sticky top-0 z-10 flex items-center gap-2 bg-popover py-1">
              <span className="text-xs font-semibold text-muted-foreground">
                {group.label}
              </span>
              <div className="h-px flex-1 bg-border/60" />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {group.options.map((option) => {
                const isActive = value === option.reportDate;

                return (
                  <button
                    key={option.reportDate}
                    type="button"
                    onClick={() => onSelect(option.reportDate)}
                    className={`
                      flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-all
                      ${
                        isActive
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-transparent hover:border-border hover:bg-muted/60"
                      }
                    `}
                  >
                    <span
                      className={`
                        h-2 w-2 shrink-0 rounded-full
                        ${getPeriodTone(option.periodKind)}
                      `}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {option.label}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground tabular-nums">
                        {option.reportDate}
                      </span>
                    </span>
                    {isActive ? <Check className="h-4 w-4 shrink-0" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {hasMorePeriods ? <div ref={sentinelRef} className="h-2" /> : null}
      </div>
    </div>
  );
}

export function PeriodSelector({
  value,
  onValueChange,
  periodOptions,
  onLoadMore,
  hasMorePeriods,
  emptyMessage = "当前模式暂无可展示的报告期。",
  headerAction,
}: PeriodSelectorProps) {
  const [open, setOpen] = useState(false);
  const isDesktop = useIsDesktop();
  const selectedOption = periodOptions.find(
    (option) => option.reportDate === value,
  );

  const handleSelect = (reportDate: string) => {
    onValueChange(reportDate);
    setOpen(false);
  };

  const trigger = (
    <Button
      type="button"
      variant="outline"
      className="w-full justify-between sm:w-auto sm:min-w-56"
    >
      <span className="min-w-0 truncate">
        {selectedOption?.label ?? "选择财报期"}
      </span>
      <ChevronDown data-icon="inline-end" />
    </Button>
  );
  const action = headerAction ? (
    <div className="shrink-0">{headerAction}</div>
  ) : null;

  const periodList = (
    <PeriodOptionList
      value={value}
      periodOptions={periodOptions}
      onSelect={handleSelect}
      onLoadMore={onLoadMore}
      hasMorePeriods={hasMorePeriods}
    />
  );

  if (!periodOptions.length) {
    return (
      <div className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <DialogTrigger asChild>{trigger}</DialogTrigger>
          {action}
        </div>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>选择财报期</DialogTitle>
            <DialogDescription className="sr-only">
              选择一个报告期后会更新当前财务报表。
            </DialogDescription>
          </DialogHeader>
          {periodList}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        {action}
      </div>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>选择财报期</DrawerTitle>
          <DrawerDescription className="sr-only">
            选择一个报告期后会更新当前财务报表。
          </DrawerDescription>
        </DrawerHeader>
        <div className="px-4 pb-4">{periodList}</div>
      </DrawerContent>
    </Drawer>
  );
}
