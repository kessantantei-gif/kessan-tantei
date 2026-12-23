import { unstable_cache } from "next/cache";
import { loadAllSupabaseRows } from "@/lib/load-all-supabase-rows";
import type { RankingCompany } from "@/lib/rankings/types";
import { supabaseAdmin } from "@/lib/supabase";

type SpecialSecurityRow = {
  ticker: string;
  is_reit: boolean | null;
  is_foreign: boolean | null;
};

const CORE_FINANCIAL_KEYS = [
  "revenue",
  "operatingIncome",
  "operatingCF",
  "assets",
  "netAssets",
] as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasMinimumFinancialData(company: RankingCompany) {
  const financials = company.financials;
  if (!financials) return false;

  const availableCoreFields = CORE_FINANCIAL_KEYS.filter((key) =>
    isFiniteNumber(financials[key])
  ).length;

  return availableCoreFields >= 2;
}

function companyQuery(marketSegment: string) {
  return supabaseAdmin
    .from("company_analyses")
    .select("ticker, company_name, score, danger_score, risk_level, financials, history, risk")
    .eq("market_segment", marketSegment)
    .neq("risk_level", "EXCLUDED")
    .order("ticker", { ascending: true });
}

function specialSecuritiesQuery(marketSegment: string) {
  return loadAllSupabaseRows<SpecialSecurityRow>(
    `${marketSegment}特殊銘柄取得失敗`,
    (from, to) =>
      supabaseAdmin
        .from("all_market_companies")
        .select("ticker, is_reit, is_foreign")
        .eq("market_segment", marketSegment)
        .eq("listing_status", "listed")
        .order("ticker", { ascending: true })
        .range(from, to)
  );
}

function eligibleCompanies(companies: RankingCompany[], specialSecurities: SpecialSecurityRow[]) {
  const excludedTickers = new Set(
    specialSecurities
      .filter((company) => company.is_reit === true || company.is_foreign === true)
      .map((company) => company.ticker)
  );

  return companies.filter(
    (company) =>
      !excludedTickers.has(company.ticker) && hasMinimumFinancialData(company)
  );
}

// Keep audits on fresh rows. The website uses bounded keyset pages because
// a whole market including financial history can exceed a data-cache entry.
export async function loadRankingCompaniesUncached(marketSegment: string) {
  const [companies, special] = await Promise.all([
    loadAllSupabaseRows<RankingCompany>(
      `${marketSegment}ランキング会社取得失敗`,
      (from, to) => companyQuery(marketSegment).range(from, to)
    ),
    specialSecuritiesQuery(marketSegment),
  ]);
  return eligibleCompanies(companies, special);
}

const PAGE_SIZE = 160;
const loadPage = unstable_cache(
  async (market: string, after: string) => {
    const query = companyQuery(market).limit(PAGE_SIZE);
    if (after) query.gt("ticker", after);
    const { data, error } = await query;
    if (error) throw new Error("ランキング会社取得失敗: " + error.message);
    return (data ?? []) as RankingCompany[];
  },
  ["ranking-companies-v3-page"],
  { revalidate: 1800 }
);

const loadSpecial = unstable_cache(specialSecuritiesQuery, ["ranking-special-v3"], {
  revalidate: 1800,
});

async function loadPages(market: string) {
  const rows: RankingCompany[] = [];
  let after = "";
  for (;;) {
    const page = await loadPage(market, after);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
    const last = page[page.length - 1].ticker;
    if (!last || last <= after) throw new Error("ランキングの銘柄順が不正です");
    after = last;
  }
}

export async function loadRankingCompanies(marketSegment: string) {
  const [companies, special] = await Promise.all([
    loadPages(marketSegment),
    loadSpecial(marketSegment),
  ]);
  return eligibleCompanies(companies, special);
}
