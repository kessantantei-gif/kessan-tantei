// Keep only the fields actually used by ranking cards and the focus groups.
// The full history and risk payload belong on the company page.
export function compactLandingRow<T extends { financials?: object | null }>(row: T): T {
  if (!row.financials) return row;
  const {
    revenue, operatingIncome, operatingCF, revenueGrowth, operatingMargin, operatingCFGrowth,
  } = row.financials as Record<string, number | null | undefined>;
  return {
    ...row,
    financials: {
      revenue, operatingIncome, operatingCF, revenueGrowth, operatingMargin, operatingCFGrowth,
    },
  };
}
