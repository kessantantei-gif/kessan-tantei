import fs from "node:fs";
import path from "node:path";

function read(file: string) {
  return fs.readFileSync(path.join(process.cwd(), file), "utf8");
}

const failures: string[] = [];

function requireText(file: string, text: string) {
  if (!read(file).includes(text)) failures.push(`${file}: missing ${text}`);
}

function forbidText(file: string, text: string) {
  if (read(file).includes(text)) failures.push(`${file}: forbidden ${text}`);
}

// The December 2026 outage policy is part of the release contract, not
// merely a conversational preference or an unverified memory.
requireText(
  "docs/operations/free-tier-uptime-rule.md",
  "絶対ルール：Vercel HobbyのCPU無料枠超過による停止を再発させない"
);
requireText("scripts/sync-daily-news.ts", "fetch_news_retry_tickers");
requireText("scripts/sync-daily-news.ts", "if (totals.failed > 0)");
requireText("scripts/download-edinet.ts", "AbortSignal.timeout(30000)");
requireText("scripts/sync-tdnet-quarterly.ts", "classifyTdnetTitle(title, xbrl?.href ?? null)");
requireText(".github/workflows/site-uptime.yml", "production-uptime-guard");

const vercelConfig = JSON.parse(read("vercel.json")) as { crons?: unknown[] };
if (Array.isArray(vercelConfig.crons) && vercelConfig.crons.length > 0) {
  failures.push("vercel.json: Vercel Cron must remain disabled; scheduled refresh runs in GitHub Actions");
}

requireText("lib/company-master-runtime.ts", "unstable_cache");
requireText("lib/company-master-runtime.ts", "loadRuntimeCompanyMasterEntry");
requireText("lib/company-master-runtime.ts", "runtime-company-master-entry-v2");
requireText("lib/company-master-runtime.ts", ".eq(\"ticker\", ticker)");

requireText("app/company/[ticker]/layout.tsx", "loadRuntimeCompanyMasterEntry");
requireText("app/company/[ticker]/layout.tsx", "company-layout-context-v2");
forbidText("app/company/[ticker]/layout.tsx", "loadRuntimeCompanyMasterMap");

// Public SSR data may be cached, but personalized access and reactions must not be.
requireText("components/company-report.tsx", "company-page-public-core-v1");
requireText("components/company-report.tsx", "company-page-public-news-v1");
requireText("components/company-report.tsx", "loadCompanyPublicCore(ticker)");
requireText("app/company/[ticker]/page.tsx", "const { userId } = await auth()");

requireText("components/company-ai-summary.tsx", "cache: \"force-cache\"");
requireText("components/company-ai-summary.tsx", "isSignedIn");
forbidText(
  "components/company-ai-summary.tsx",
  "fetch(`/api/company/${ticker}/ai-summary`, { cache: \"no-store\" })"
);

requireText("next.config.ts", "/api/company/:ticker/ai-summary");
requireText("next.config.ts", "s-maxage=3600");
requireText("next.config.ts", "stale-while-revalidate=86400");

// The busiest market landing pages must share their *public* work across
// visitors, but access rights and paid/free ranking locks must stay private.
for (const [file, markers] of [
  ["app/growth-home.tsx", [
    "growth-home-companies-v2",
    "growth-home-news-v2",
    "revalidate: 900",
    "revalidate: 300",
    "loadGrowthHomeNews(companies.map(",
    "isProUser()",
  ]],
  ["components/market-building-page.tsx", [
    "market-landing-companies-v2",
    "market-landing-news-v2",
    "revalidate: 900",
    "revalidate: 300",
    "loadMarketCompanies(marketSlug)",
    "loadMarketNews(marketSlug, companyData.companies.map(",
    "isProUser()",
  ]],
] as const) {
  for (const marker of markers) requireText(file, marker);
  const publicCacheRegion = read(file).split("export default async function")[0];
  if (publicCacheRegion.includes("isProUser()")) {
    failures.push(`${file}: user-specific Pro check must never execute inside shared caches`);
  }
}

requireText("lib/load-ranking-companies.ts", "unstable_cache");
requireText("lib/load-ranking-companies.ts", "ranking-companies-v3-page");

// Full-market peer comparisons must use bounded, shared caches rather than
// downloading and decoding thousands of financial records on every request.
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "unstable_cache");
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "loadComparisonPeersPage");
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "loadComparisonMarketsPage");
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "PEER_PAGE_SIZE");
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "s-maxage=900");
requireText("app/api/company/[ticker]/peer-comparison/route.ts", "stale-while-revalidate=1800");

// News search needs the complete listed-company directory for name matching,
// but the lookup must be shared across visitors, without suppressing fresh news.
requireText("app/news/page.tsx", "const loadListedCompanies = unstable_cache(");
requireText("app/news/page.tsx", "const loadMarketTickers = unstable_cache(");
requireText("app/news/page.tsx", 'revalidate: 1800');

const guest = "app/public-view/company/[ticker]/page.tsx";
const personal = "app/company/[ticker]/page.tsx";
requireText(guest, "return <CompanyReport params={params} />");
requireText(guest, "export const revalidate = 300");
requireText(personal, 'dynamic = "force-dynamic"');
requireText(personal, "loadViewer={loadViewer}");
requireText(personal, "await consumeFreeAiUseIfNeeded()");
requireText("components/company-report.tsx", "allowed: false, isPro: false");
requireText("components/company-report.tsx", "company-statements-v1");
for (const file of [guest, "components/company-report.tsx"]) {
  for (const token of ["auth()", "canViewAiAnalysis(", "loadBoard(", "consumeFreeAiUseIfNeeded("]) {
    forbidText(file, token);
  }
}
forbidText("lib/company-board-data.ts", "unstable_cache");
requireText("app/api/company/[ticker]/board/route.ts", "loadBoard(ticker, null)");
requireText("app/api/company/[ticker]/board/route.ts", "private, no-store");
requireText("lib/load-ranking-companies.ts", "const PAGE_SIZE = 160");
requireText("components/market-ranking-page.tsx", "market-ranking-positions-v1");
requireText("components/market-ranking-page.tsx", "publicOnly ? false : await isProUser()");
requireText("components/market-ranking-page.tsx", "pro ? await loadPositions(");
requireText("components/market-ranking-page.tsx", "previewRanking(rows, ranking, FREE_VISIBLE_S_RANK_LIMIT)");
forbidText("components/market-ranking-page.tsx", "rankCompanies(companies, ranking).length");
forbidText("app/ranking/page.tsx", "rankCompanies(");
for (const file of ["components/market-ranking-page.tsx", "components/ranking-results.tsx",
  "app/companies/[market]/[[...page]]/page.tsx"]) {
  requireText(file, "prefetch={false}");
}

if (failures.length > 0) {
  console.error("Vercel CPU regression audit failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Vercel CPU regression audit passed.");
