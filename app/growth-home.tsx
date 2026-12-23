import { compactLandingRow } from "@/lib/landing-financials";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase";
import RankingCard, { type RankingCompany } from "@/components/RankingCard";
import CompanySearch from "@/components/company-search";
import {
  FREE_VISIBLE_S_RANK_LIMIT,
  isProUser,
} from "@/lib/pro-engine";
import { loadAllSupabaseRows } from "@/lib/load-all-supabase-rows";

type NewsItem = {
  id: string | number;
  ticker?: string | null;
  title: string;
  url: string;
  source?: string | null;
  published_at?: string | null;
};

type FocusGroup = {
  label: string;
  title: string;
  description: string;
  tone: "green" | "cyan" | "red";
  companies: RankingCompany[];
};

function formatNewsDate(value?: string | null) {
  if (!value) return "日付不明";

  return new Date(value).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isActiveCompany(company: RankingCompany) {
  return company.risk_level !== "EXCLUDED";
}

function byNumber(getter: (company: RankingCompany) => number, desc = true) {
  return (a: RankingCompany, b: RankingCompany) =>
    desc ? getter(b) - getter(a) : getter(a) - getter(b);
}

function applyRankingLock(companies: RankingCompany[], isPro: boolean) {
  if (isPro) return companies;

  return companies.map((company, index) => {
    if (index < FREE_VISIBLE_S_RANK_LIMIT) return company;

    return {
      ...company,
      locked: true,
    };
  });
}

function metricValue(company: RankingCompany, key: string) {
  const value = company.financials?.[key as keyof typeof company.financials];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function focusToneClasses(tone: FocusGroup["tone"]) {
  if (tone === "green") {
    return "border-green-400/20 bg-green-500/10 text-green-200";
  }
  if (tone === "cyan") {
    return "border-cyan-400/20 bg-cyan-500/10 text-cyan-200";
  }
  return "border-red-400/20 bg-red-500/10 text-red-200";
}

async function loadCompaniesUncached() {
  const companies = await loadAllSupabaseRows<RankingCompany>(
    "グロース市場ホーム会社取得失敗",
    (from, to) =>
      supabaseAdmin
        .from("company_analyses")
        .select(
          "ticker, company_name, score, danger_score, risk_level, financials"
        )
        .eq("market_segment", "growth")
        .neq("risk_level", "EXCLUDED")
        .order("ticker", { ascending: true })
        .range(from, to)
  );

  return companies.filter(isActiveCompany).map(compactLandingRow);
}

// Cache the same public market dataset across visitors. Never include auth,
// account plan, or user-specific search history in these shared cache entries.
const loadCompanies = unstable_cache(
  loadCompaniesUncached,
  ["growth-home-companies-v2"],
  { revalidate: 900 }
);

function chunkTickers(tickers: string[], size = 100) {
  const chunks: string[][] = [];
  for (let index = 0; index < tickers.length; index += size) {
    chunks.push(tickers.slice(index, index + size));
  }
  return chunks;
}

async function loadNewsUncached(growthTickers: string[]) {
  if (growthTickers.length === 0) return [];

  const batches = await Promise.all(
    chunkTickers(growthTickers).map(async (tickers) => {
      const { data, error } = await supabaseAdmin
        .from("growth_news")
        .select("id, ticker, title, summary, url, source, published_at, created_at")
        .in("ticker", tickers)
        .not("url", "is", null)
        .order("published_at", { ascending: false })
        .limit(3);

      if (error) {
        throw new Error("グロースニュース取得失敗: " + error.message);
      }

      return (data ?? []) as NewsItem[];
    })
  );

  return batches
    .flat()
    .sort((a, b) => {
      const aTime = a.published_at ? new Date(a.published_at).getTime() : 0;
      const bTime = b.published_at ? new Date(b.published_at).getTime() : 0;
      return bTime - aTime;
    })
    .slice(0, 3);
}

// Only news content is shared and refreshed more often than financials.
// User-specific Pro visibility remains evaluated on *every* request.
const loadGrowthHomeNews = unstable_cache(
  loadNewsUncached,
  ["growth-home-news-v2"],
  { revalidate: 300 }
);

export default async function HomePage({ publicOnly = false }: { publicOnly?: boolean }) {
  const [companies, isPro] = await Promise.all([
    loadCompanies(),
    publicOnly ? false : isProUser(),
  ]);

  const news = await loadGrowthHomeNews(companies.map((row) => row.ticker));

  const searchCompanies = companies.map((company) => ({
    ticker: company.ticker,
    company_name: company.company_name,
    score: company.score,
    danger_score: company.danger_score,
  }));

  const scoreTopRaw = [...companies]
    .sort(byNumber((c) => c.score))
    .slice(0, 5);
  const scoreTop = applyRankingLock(scoreTopRaw, isPro);

  const revenueTopRaw = [...companies]
    .filter((c) => (c.financials?.revenue ?? 0) > 0)
    .sort(byNumber((c) => c.financials?.revenue ?? 0))
    .slice(0, 5);
  const revenueTop = applyRankingLock(revenueTopRaw, isPro);

  const operatingIncomeTopRaw = [...companies]
    .filter((c) => (c.financials?.operatingIncome ?? 0) !== 0)
    .sort(byNumber((c) => c.financials?.operatingIncome ?? 0))
    .slice(0, 5);
  const operatingIncomeTop = applyRankingLock(operatingIncomeTopRaw, isPro);

  const operatingCFTopRaw = [...companies]
    .filter((c) => (c.financials?.operatingCF ?? 0) !== 0)
    .sort(byNumber((c) => c.financials?.operatingCF ?? 0))
    .slice(0, 5);
  const operatingCFTop = applyRankingLock(operatingCFTopRaw, isPro);

  const dangerTopRaw = [...companies]
    .sort(byNumber((c) => c.danger_score))
    .slice(0, 5);
  const dangerTop = applyRankingLock(dangerTopRaw, isPro);

  const focusGroups: FocusGroup[] = [
    {
      label: "QUALITY GROWTH",
      title: "売上成長20%以上 × 営業黒字",
      description: "売上成長率20%以上かつ営業利益率0%以上。Financial Score順。",
      tone: "green",
      companies: [...companies]
        .filter(
          (company) =>
            (metricValue(company, "revenueGrowth") ?? -Infinity) >= 20 &&
            (metricValue(company, "operatingMargin") ?? -Infinity) >= 0
        )
        .sort(byNumber((company) => company.score))
        .slice(0, 3),
    },
    {
      label: "CASH IMPROVEMENT",
      title: "営業CF改善",
      description: "営業CF成長率がプラスの企業。改善率順。",
      tone: "cyan",
      companies: [...companies]
        .filter(
          (company) =>
            (metricValue(company, "operatingCFGrowth") ?? 0) > 0
        )
        .sort(
          byNumber(
            (company) => metricValue(company, "operatingCFGrowth") ?? 0
          )
        )
        .slice(0, 3),
    },
    {
      label: "RISK WATCH",
      title: "Danger Score上位",
      description: "Danger Scoreが高い企業。スコア降順。",
      tone: "red",
      companies: [...companies]
        .sort(byNumber((company) => company.danger_score))
        .slice(0, 3),
    },
  ];

  const proRankingLinks = [
    {
      href: "/ranking/margin-improvement",
      label: "利益率改善",
      description: "営業利益率の前期差を比較",
    },
    {
      href: "/ranking/ocf-improvement",
      label: "営業CF改善",
      description: "営業CFの前期差を比較",
    },
    {
      href: "/ranking/rule40-excellent",
      label: "Rule of 40",
      description: "売上成長率＋営業利益率を比較",
    },
    {
      href: "/ranking/risk-signal",
      label: "警戒シグナル",
      description: "Danger Scoreと構成項目を確認",
    },
  ];

  return (
    <main className="min-h-screen bg-[#050816] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(34,197,94,0.16),transparent_32%),radial-gradient(circle_at_top_left,_rgba(59,130,246,0.16),transparent_28%),radial-gradient(circle_at_bottom,_rgba(168,85,247,0.12),transparent_35%)]" />

      <section className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-10">
          <p className="text-xs font-black tracking-[0.3em] text-green-300 sm:text-sm">
            GROWTH MARKET / FINANCIAL SIGNALS
          </p>

          <h1 className="mt-4 text-4xl font-black leading-tight sm:text-7xl">
            グロース市場の決算を、
            <br />
            同じ基準で比較する。
          </h1>

          <p className="mt-5 max-w-4xl text-sm leading-7 text-slate-300 sm:mt-6 sm:text-lg sm:leading-9">
            公式開示からFinancial Score、Danger Score、売上成長率、営業利益率、営業CF、財務安全性を共通ルールで整理します。
            順位・判定・警戒シグナルから企業間の差を確認できます。
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link prefetch={false}
              href="/ranking"
              className="inline-flex items-center rounded-2xl bg-green-400 px-5 py-3 font-black text-slate-950 transition hover:bg-green-300"
            >
              決算ランキング →
            </Link>
            <Link prefetch={false}
              href="/about-growth"
              className="inline-flex items-center rounded-2xl border border-white/10 bg-black/20 px-5 py-3 font-bold text-slate-300 transition hover:border-white/20 hover:text-white"
            >
              スコア・判定ルール
            </Link>
          </div>

          <div className="mt-6 max-w-3xl">
            <CompanySearch companies={searchCompanies} />
          </div>

          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-green-400/20 bg-green-500/10 p-5">
              <p className="text-sm text-green-300">解析済み</p>
              <p className="mt-2 text-4xl font-black">{companies.length}社</p>
            </div>
            <div className="rounded-2xl border border-yellow-400/20 bg-yellow-500/10 p-5">
              <p className="text-sm text-yellow-300">Financial Score</p>
              <p className="mt-2 text-2xl font-black">0 - 100</p>
            </div>
            <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/10 p-5">
              <p className="text-sm text-cyan-300">データ更新</p>
              <p className="mt-2 text-2xl font-black">公式開示連携</p>
            </div>
          </div>
        </div>

        <section className="mt-6 rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-black tracking-[0.28em] text-yellow-300">
                SIGNAL BOARD
              </p>
              <h2 className="mt-2 text-2xl font-black sm:text-3xl">
                注目シグナル
              </h2>
              <p className="mt-2 text-sm leading-7 text-slate-400">
                取得済みの最新決算を固定条件で3方向に抽出しています。
              </p>
            </div>
            <Link prefetch={false}
              href="/ranking"
              className="text-sm font-bold text-yellow-200 hover:text-yellow-100"
            >
              全ランキング →
            </Link>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            {focusGroups.map((group) => (
              <div
                key={group.label}
                className={`rounded-2xl border p-4 ${focusToneClasses(
                  group.tone
                )}`}
              >
                <p className="text-[11px] font-black tracking-[0.22em]">
                  {group.label}
                </p>
                <h3 className="mt-2 text-lg font-black text-white">
                  {group.title}
                </h3>
                <p className="mt-2 text-xs leading-6 text-slate-400">
                  {group.description}
                </p>
                <div className="mt-4 space-y-2">
                  {group.companies.length === 0 ? (
                    <p className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-slate-400">
                      対象データなし
                    </p>
                  ) : (
                    group.companies.map((company, index) => (
                      <Link prefetch={false}
                        key={company.ticker}
                        href={`/company/${company.ticker}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-sm transition hover:bg-white/10"
                      >
                        <span className="min-w-0 truncate font-bold text-white">
                          {index + 1}. {company.company_name}
                        </span>
                        <span className="shrink-0 text-xs font-black text-slate-300">
                          {group.tone === "red"
                            ? `Danger ${company.danger_score}`
                            : `Score ${company.score}`}
                        </span>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <Link prefetch={false}
          href="/ranking"
          className="group mt-6 block rounded-3xl border border-green-400/20 bg-gradient-to-br from-green-500/15 to-cyan-500/5 p-6 backdrop-blur-xl transition hover:-translate-y-0.5 hover:border-green-300/50 sm:p-8"
        >
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-bold tracking-[0.25em] text-green-300">
                RANKING PORTAL
              </p>
              <h2 className="mt-3 text-2xl font-black sm:text-3xl">
                指標別ランキング
              </h2>
              <p className="mt-3 max-w-3xl leading-7 text-slate-300">
                Financial Score、売上成長、利益率、営業CF、安全性、Danger Scoreなどの同一指標で企業を並べます。
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-green-400 px-5 py-3 font-black text-slate-950 transition group-hover:bg-green-300">
              一覧 →
            </span>
          </div>
        </Link>

        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          <RankingCard
            title="Financial Score"
            description="総合スコア降順。Freeは上位3社まで。"
            href="/ranking/score"
            companies={scoreTop}
            metric="score"
          />
          <RankingCard
            title="売上高"
            description="直近売上高の降順。Freeは上位3社まで。"
            href="/ranking/revenue"
            companies={revenueTop}
            metric="revenue"
          />
          <RankingCard
            title="営業利益"
            description="直近営業利益の降順。Freeは上位3社まで。"
            href="/ranking/operating-income"
            companies={operatingIncomeTop}
            metric="operatingIncome"
          />
          <RankingCard
            title="営業CF"
            description="直近営業CFの降順。Freeは上位3社まで。"
            href="/ranking/operating-cash-flow"
            companies={operatingCFTop}
            metric="operatingCF"
          />
          <div className="lg:col-span-2">
            <RankingCard
              title="Danger Score"
              description="Danger Scoreの降順。Freeは上位3社まで。"
              href="/ranking/risk-signal"
              companies={dangerTop}
              metric="danger"
            />
          </div>
        </div>

        <section className="mt-6 rounded-3xl border border-yellow-400/25 bg-gradient-to-br from-yellow-500/15 via-white/[0.04] to-orange-500/10 p-5 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-black tracking-[0.28em] text-yellow-300">
                PRO RANKINGS
              </p>
              <h2 className="mt-2 text-2xl font-black sm:text-3xl">
                Pro指標
              </h2>
              <p className="mt-2 text-sm leading-7 text-slate-300">
                全順位、比較値、判定根拠、警戒シグナル内訳を表示します。
              </p>
            </div>
            <span className="w-fit rounded-full bg-yellow-400 px-3 py-1 text-xs font-black text-slate-950">
              {isPro ? "Pro利用中" : "初月100円"}
            </span>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {proRankingLinks.map((item) => (
              <Link prefetch={false}
                key={item.href}
                href={item.href}
                className="rounded-2xl border border-yellow-300/20 bg-black/20 p-4 transition hover:-translate-y-0.5 hover:bg-yellow-400/10"
              >
                <p className="font-black text-yellow-100">{item.label}</p>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                  {item.description}
                </p>
                <span className="mt-4 inline-block text-sm font-bold text-yellow-200">
                  開く →
                </span>
              </Link>
            ))}
          </div>

          {!isPro ? (
            <Link prefetch={false}
              href="/pricing"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-yellow-400 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-yellow-300"
            >
              Proの全指標を見る
            </Link>
          ) : null}
        </section>

        <section className="mt-6 rounded-3xl border border-yellow-400/20 bg-yellow-500/10 p-5 backdrop-blur-xl sm:p-7">
          <h2 className="text-2xl font-black sm:text-3xl">Proで追加される情報</h2>
          <p className="mt-3 leading-8 text-slate-300">
            ランキング4位以降、警戒シグナルのスコア影響、詳細判定、比較可能な決算変化を確認できます。
          </p>
          <Link prefetch={false}
            href="/pricing"
            className="mt-5 inline-flex rounded-2xl bg-yellow-400 px-5 py-3 font-black text-slate-950 hover:bg-yellow-300"
          >
            Proの内容を確認
          </Link>
        </section>

        <section className="mt-6 rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-5 backdrop-blur-xl sm:p-7">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-black tracking-[0.25em] text-cyan-300">
                GROWTH NEWS
              </p>
              <h2 className="mt-2 text-2xl font-black sm:text-3xl">
                グロースニュース
              </h2>
            </div>
            <Link prefetch={false}
              href="/news"
              className="text-sm font-bold text-cyan-300 hover:text-cyan-200"
            >
              一覧 →
            </Link>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {news.length === 0 ? (
              <p className="text-slate-400">ニュースなし</p>
            ) : (
              news.map((item: NewsItem) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-2xl border border-white/10 bg-black/20 p-4 transition hover:border-cyan-400/40 hover:bg-white/10"
                >
                  <p className="font-bold leading-7">{item.title}</p>
                  <p className="mt-3 text-sm text-slate-400">
                    {item.source || "Google News"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatNewsDate(item.published_at)}
                  </p>
                </a>
              ))
            )}
          </div>
        </section>
      </section>
    </main>
  );
}
