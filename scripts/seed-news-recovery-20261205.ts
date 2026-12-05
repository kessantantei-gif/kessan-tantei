import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { supabaseAdmin } from "../lib/supabase";
import { loadAllListedCompanies } from "../lib/news-ingestion";

// One-time catch-up after the 2026-11-05–2026-12-05 Vercel pause.
// Historic daily logs show the round-robin offset around 2,000 on 11/23
// and 2,440 on 12/05. Include a conservative buffer for listing changes.
// Existing news rows remain untouched; their URLs are deduplicated by ingestion.
const START_OFFSET = 1160;
const END_OFFSET = 2440;
const QUEUE_KEY = "fetch_news_retry_tickers";
const MARKER_KEY = "news_pause_20261205_recovery_seeded";

async function loadValue(key: string) {
  const { data, error } = await supabaseAdmin
    .from("cron_state")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`ニュース復旧状態取得失敗 ${key}: ${error.message}`);
  return data?.value ? String(data.value) : "";
}

async function saveValue(key: string, value: string) {
  const { error } = await supabaseAdmin.from("cron_state").upsert({
    key,
    value,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`ニュース復旧状態保存失敗 ${key}: ${error.message}`);
}

async function main() {
  if (await loadValue(MARKER_KEY)) {
    console.log("News outage backfill already seeded; no repeated enqueue.");
    return;
  }

  const allCompanies = await loadAllListedCompanies();
  if (allCompanies.length < END_OFFSET) {
    throw new Error(`News recovery aborted: expected at least ${END_OFFSET} listed companies, got ${allCompanies.length}`);
  }
  const existingString = await loadValue(QUEUE_KEY);
  const existing: unknown = existingString ? JSON.parse(existingString) : [];
  if (!Array.isArray(existing) || !existing.every((ticker) => typeof ticker === "string")) {
    throw new Error("News retry queue is malformed; no overwrite performed.");
  }

  const selected = allCompanies.slice(START_OFFSET, END_OFFSET).map((company) => company.ticker);
  // Prioritize the 40 companies that entirely failed in the Dec 5 run.
  const mostRecent = selected.slice(-40);
  const ordered = [...mostRecent, ...selected.slice(0, -40), ...(existing as string[])];
  const listedTickers = new Set(allCompanies.map((company) => company.ticker));
  const queue = [...new Set(ordered)].filter((ticker) => listedTickers.has(ticker));

  await saveValue(QUEUE_KEY, JSON.stringify(queue));
  await saveValue(MARKER_KEY, new Date().toISOString());
  console.log(JSON.stringify({
    recovery: "2026-11-05..2026-12-05",
    firstOffset: START_OFFSET,
    lastOffsetExclusive: END_OFFSET,
    enqueued: selected.length,
    existingPending: (existing as string[]).length,
    totalPending: queue.length,
    remainingUntilVerified: queue.length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
