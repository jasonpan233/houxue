import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

const TAB_SKELETONS = Array.from({ length: 5 });
const QUOTE_METRIC_SKELETONS = Array.from({ length: 6 });
const METRIC_CARD_SKELETONS = Array.from({ length: 6 });
const CHART_BAR_SKELETONS = Array.from({ length: 8 });

function StockSummarySkeleton() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-5 w-16" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-14 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {QUOTE_METRIC_SKELETONS.map((_, index) => (
            <div
              key={index}
              className="rounded-md border bg-background px-4 py-3"
            >
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-2 h-6 w-24" />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-4">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-48" />
        </div>
      </CardContent>
    </Card>
  );
}

function MetricCardSkeleton() {
  return (
    <section className="min-w-0 rounded-md border bg-background p-4">
      <div className="flex min-h-11 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-20" />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3 w-12" />
        </div>
      </div>

      <div className="mt-3 flex h-44 items-end gap-2 rounded-md border border-dashed px-3 pb-3">
        {CHART_BAR_SKELETONS.map((_, index) => (
          <Skeleton
            key={index}
            className="w-full"
            style={{ height: `${40 + ((index * 23) % 96)}px` }}
          />
        ))}
      </div>
    </section>
  );
}

function StockDetailContentSkeleton() {
  return (
    <Card>
      <CardContent className="flex flex-col gap-6 pt-6">
        <div className="grid grid-cols-5 gap-1">
          {TAB_SKELETONS.map((_, index) => (
            <Skeleton key={index} className="h-8 min-w-0" />
          ))}
        </div>

        <Separator />

        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {METRIC_CARD_SKELETONS.map((_, index) => (
            <MetricCardSkeleton key={index} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Loading() {
  return (
    <div
      aria-busy="true"
      className="container mx-auto max-w-6xl px-4 py-8"
    >
      <span className="sr-only">正在加载股票详情...</span>
      <div className="flex flex-col gap-6">
        <StockSummarySkeleton />
        <StockDetailContentSkeleton />
      </div>
    </div>
  );
}
