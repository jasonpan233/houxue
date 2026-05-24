import type {
  FinancialSection,
  FinancialStatementKey,
  StatementSectionsData,
} from '@/lib/types';
import { FinancialTable } from './financial-table';

export type StatementTabValue = 'balance' | 'income' | 'cashflow';

const BALANCE_SHEET_ASSET_SECTION_TITLES = new Set(['流动资产', '非流动资产']);
const BALANCE_SHEET_LIABILITY_SECTION_TITLES = new Set(['流动负债', '非流动负债']);
const BALANCE_SHEET_EQUITY_SECTION_TITLES = new Set(['股东权益']);

function BalanceSheetColumns({ sections }: { sections: FinancialSection[] }) {
  const assetSections = sections.filter((section) =>
    BALANCE_SHEET_ASSET_SECTION_TITLES.has(section.title ?? ''),
  );
  const liabilitySections = sections.filter((section) =>
    BALANCE_SHEET_LIABILITY_SECTION_TITLES.has(section.title ?? ''),
  );
  const equitySections = sections.filter((section) =>
    BALANCE_SHEET_EQUITY_SECTION_TITLES.has(section.title ?? ''),
  );
  const summarySections = sections.filter(
    (section) =>
      !BALANCE_SHEET_ASSET_SECTION_TITLES.has(section.title ?? '') &&
      !BALANCE_SHEET_LIABILITY_SECTION_TITLES.has(section.title ?? '') &&
      !BALANCE_SHEET_EQUITY_SECTION_TITLES.has(section.title ?? ''),
  );

  if (!assetSections.length || !liabilitySections.length) {
    return <FinancialTable sections={sections} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">资产</h3>
          </div>
          <FinancialTable sections={assetSections} />
        </section>
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">负债</h3>
          </div>
          <FinancialTable sections={liabilitySections} />
        </section>
      </div>
      {equitySections.length ? (
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">股东权益</h3>
          </div>
          <FinancialTable sections={equitySections} />
        </section>
      ) : null}
      {summarySections.length ? (
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">汇总</h3>
          </div>
          <FinancialTable sections={summarySections} />
        </section>
      ) : null}
    </div>
  );
}

export function FinancialStatementView({
  statementKey,
  data,
}: {
  statementKey: FinancialStatementKey;
  data: StatementSectionsData;
}) {
  if (statementKey === 'balanceSheet') {
    return <BalanceSheetColumns sections={data.sections} />;
  }

  return <FinancialTable sections={data.sections} />;
}
