import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { supabaseAdmin } from "../lib/supabase";
import {
  loadAllListedCompanies,
  mergeNewsResults,
  processCompanyNews,
  type NewsProcessResult,
} from "../lib/news-ingestion";

async function getNextOffset(total: number) {
  const { data, error } = await supabaseAdmin
    .from("cron_state")
    .select("value")
    .eq("key", "fetch_news_offset")
    .maybeSingle();

  if (error) throw new Error(`ニュース進捗取得失敗: ${error.message}`);

  const current = Number(data?.value ?? 0);
  if (!Number.isFinite(current) || current < 0 || current >= total) return 0;
  return current;
}

async function saveNextOffset(nextOffset: number) {
  const { error } = await supabaseAdmin.from("cron_state").upsert({
    key: "fetch_news_offset",
    value: String(nextOffset),
    updated_at: new Date().toISOString(),
  });

  if (error) throw new Error(`ニュース進捗保存失敗: ${error.message}`);
}

// Failed news fetches must survive the daily round-robin cursor advance.
// Store only ticker codes in the existing cron_state table (no new schema).
const RETRY_STATE_KEY = "fetch_news_retry_tickers";

async function getRetryTickers(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("cron_state")
    .select("value")
    .eq("key", RETRY_STATE_KEY)
    .maybeSingle();
  if (error) throw new Error(`ニュース再取得待ち取得失敗: ${error.message}`);
  if (!data?.value) return [];
  const parsed: unknown = JSON.parse(String(data.value));
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
    throw new Error("ニュース再取得待ちの保存形式が不正です");
  }
  return [...new Set(parsed as string[])];
}

async function saveRetryTickers(tickers: string[]) {
  const { error } = await supabaseAdmin.from("cron_state").upsert({
    key: RETRY_STATE_KEY,
    value: JSON.stringify([...new Set(tickers)]),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`ニュース再取得待ち保存失敗: ${error.message}`);
}

async function processWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<NewsProcessResult>
) {
  const results: NewsProcessResult[] = [];

  for (let index = 0; index < items.length; index += concurrency) {
    const chunk = items.slice(index, index + concurrency);
    results.push(...(await Promise.all(chunk.map(worker))));
  }

  return results;
}

async function main() {
  const companies = await loadAllListedCompanies();
  const batchSize = Math.max(1, Number(process.env.NEWS_CRON_BATCH_SIZE || 40));
  const retryBatchSize = Math.min(80, Math.max(1, Number(process.env.NEWS_CRON_RETRY_BATCH_SIZE || 40)));
  const concurrency = Math.max(1, Number(process.env.NEWS_CRON_CONCURRENCY || 8));
  const perCompany = Math.max(1, Number(process.env.NEWS_CRON_PER_COMPANY || 3));
  const offset = await getNextOffset(companies.length);
  const retryTickers = await getRetryTickers();
  const companyMap = new Map(companies.map((company) => [company.ticker, company]));
  const retryTargets = retryTickers
    .slice(0, retryBatchSize)
    .map((ticker) => companyMap.get(ticker))
    .filter((company): company is (typeof companies)[number] => Boolean(company));
  const freshTargets = companies.slice(offset, offset + batchSize);
  const targets = [...new Map(
    [...retryTargets, ...freshTargets].map((company) => [company.ticker, company])
  ).values()];

  console.log("===== All Markets Daily News Sync Start =====");
  console.log(
    JSON.stringify(
      {
        totalCompanies: companies.length,
        offset,
        batchSize,
        concurrency,
        perCompany,
        targetCount: targets.length,
        retryQueued: retryTickers.length,
        retrySelected: retryTargets.length,
      },
      null,
      2
    )
  );

  const results = await processWithConcurrency(targets, concurrency, (company) =>
    processCompanyNews(company, perCompany)
  );
  const totals = mergeNewsResults(results);
  const failedTickers = targets
    .filter((_, index) => results[index].failed > 0)
    .map((company) => company.ticker);
  const processed = new Set(targets.map((company) => company.ticker));
  const pendingRetries = [
    ...retryTickers.filter((ticker) => !processed.has(ticker)),
    ...failedTickers,
  ];

  // Persist failures first so cursor progress never discards missing news.
  await saveRetryTickers(pendingRetries);
  const nextOffset =
    offset + freshTargets.length >= companies.length ? 0 : offset + freshTargets.length;
  await saveNextOffset(nextOffset);

  console.log("===== All Markets Daily News Sync Done =====");
  console.log(
    JSON.stringify(
      {
        totalCompanies: companies.length,
        offset,
        nextOffset,
        processed: targets.length,
        perCompany,
        retryQueuedAfter: pendingRetries.length,
        failedTickers,
        ...totals,
      },
      null,
      2
    )
  );

  // A success-shaped workflow with 40/40 failed RSS fetches hid real gaps.
  if (totals.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("全市場ニュース日次同期に失敗しました。");
  console.error(error);
  process.exit(1);
});
