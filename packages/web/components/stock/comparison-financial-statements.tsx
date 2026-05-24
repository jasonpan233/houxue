import type { ReactNode } from 'react';
import type { ComparisonStatementSeriesData } from '@/lib/types';
import { FinancialComparisonTable } from '@/components/stock/financial-comparison-table';

interface ComparisonFinancialStatementProps {
  data: ComparisonStatementSeriesData;
  lastColumnHeaderAction?: ReactNode;
}

export function ComparisonFinancialStatement({
  data,
  lastColumnHeaderAction,
}: ComparisonFinancialStatementProps) {
  return (
    <FinancialComparisonTable
      columns={data.columns}
      sections={data.sections}
      lastColumnHeaderAction={lastColumnHeaderAction}
    />
  );
}
