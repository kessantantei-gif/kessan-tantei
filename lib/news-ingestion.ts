import { XMLParser } from "fast-xml-parser";
import { supabaseAdmin } from "@/lib/supabase";
import { isBlockedNews } from "@/lib/news-filter";

export type ListedCompany = {
  ticker: string;
  company_name: string;
  market_segment: string | null;
};

type RssItem = {
  title?: string;
  link?: string;
  pubDate?: string;
  source?: { "#text"?: string } | string;
};

export type NewsProcessResult = {
  inserted: number;
  skipped: number;
  blocked: number;
  failed: number;
};

const parser = new XMLParser();

function normalizeItems(items: RssItem | RssItem[] | undefined): RssItem[] {
  if (!items) return [];
  return Array.isArray(items) ? items : [items];
}

function sourceText(source: RssItem["source"]) {
  if (!source) return "Google News";
  if (typeof source === "string") return source;
  return source["#text"] || "Google News";
}

function summarize(title: string) {
  return title.length > 120 ? `${title.slice(0, 120)}...` : title;
}

// Google News has returned HTTP 503/429 to GitHub-hosted runners, including
// 120/120 failures on 2026-12-05. Keep a no-fee independent RSS fallback.
// This is a process-local breaker: the next daily run retries Google again.
let googleNewsRateLimited = false;

export function normalizeBingNewsLink(raw: string): string {
  try {
    const url = new URL(raw);
    if (
      (url.hostname === "bing.com" || url.hostname.endsWith(".bing.com")) &&
      url.pathname.toLowerCase().includes("/news/apiclick")
    ) {
      const original = url.searchParams.get("url");
      if (original && /^https?:\/\//i.test(original)) return new URL(original).toString();
    }
    return /^https?:$/.test(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}

async function readRssFeed(
  url: string,
  ticker: string,
  provider: "Google News" | "Bing News"
): Promise<RssItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "kessan-tantei-news-bot/2.1",
        Accept: "application/rss+xml, application/xml, text/xml",
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      if (provider === "Google News" && [429, 503].includes(response.status)) {
        googleNewsRateLimited = true;
      }
      throw new Error(`${provider} RSS ${response.status}: ${ticker}`);
    }

    const xml = await response.text();
    const parsed = parser.parse(xml);
    const channel = parsed?.rss?.channel;
    if (!channel || typeof channel !== "object") {
      throw new Error(`${provider} returned invalid RSS XML for ${ticker}`);
    }
    const items = normalizeItems(channel.item);
    return items.map((item) => ({
      ...item,
      link: item.link
        ? provider === "Bing News"
          ? normalizeBingNewsLink(item.link)
          : item.link
        : undefined,
      source: item.source ?? provider,
    }));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRSS(company: ListedCompany) {
  const keyword = `"${company.company_name}" ${company.ticker}`;
  const query = `${keyword} 決算 OR 開示 OR IR OR 業績 OR 提携 OR 新サービス OR 上方修正 -掲示板 -株価予想 -口コミ`;
  const encodedQuery = encodeURIComponent(query);
  const googleUrl = `https://news.google.com/rss/search?q=${encodedQuery}&hl=ja&gl=JP&ceid=JP:ja`;
  const bingUrl = `https://www.bing.com/news/search?q=${encodedQuery}&format=rss&setlang=ja-JP`;

  if (!googleNewsRateLimited) {
    try {
      return await readRssFeed(googleUrl, company.ticker, "Google News");
    } catch (error) {
      // Do not hide the primary-source error. If the alternate provider also
      // fails, the caller records a failed ticker for later retry.
      console.warn(`Google News代替取得 ${company.ticker}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return readRssFeed(bingUrl, company.ticker, "Bing News");
}

export async function loadAllListedCompanies(): Promise<ListedCompany[]> {
  const rows: ListedCompany[] = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabaseAdmin
      .from("all_market_companies")
      .select("ticker, company_name, market_segment")
      .eq("listing_status", "listed")
      .in("market_segment", ["prime", "standard", "growth"])
      .order("ticker", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw new Error(`上場会社取得失敗: ${error.message}`);

    const page = (data ?? []) as ListedCompany[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  return rows;
}

export async function processCompanyNews(
  company: ListedCompany,
  perCompany = 1
): Promise<NewsProcessResult> {
  const result: NewsProcessResult = { inserted: 0, skipped: 0, blocked: 0, failed: 0 };

  try {
    let items: RssItem[];
    try {
      items = await fetchRSS(company);
    } catch (error) {
      console.warn(`ニュースRSS再試行 ${company.ticker}: ${error instanceof Error ? error.message : String(error)}`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      items = await fetchRSS(company);
    }
    let insertedForCompany = 0;

    for (const item of items.slice(0, Math.max(8, perCompany * 8))) {
      if (!item.title || !item.link) continue;

      const newsItem = {
        ticker: company.ticker,
        title: item.title,
        summary: summarize(item.title),
        url: item.link,
        source: sourceText(item.source),
        published_at: item.pubDate
          ? new Date(item.pubDate).toISOString()
          : new Date().toISOString(),
      };

      if (isBlockedNews(newsItem)) {
        result.blocked += 1;
        continue;
      }

      const { data: existing, error: existingError } = await supabaseAdmin
        .from("growth_news")
        .select("id")
        .eq("url", newsItem.url)
        .limit(1);

      if (existingError) {
        console.error(`ニュース重複照合失敗 ${company.ticker}: ${existingError.message}`);
        result.failed += 1;
        continue;
      }

      if ((existing ?? []).length > 0) {
        result.skipped += 1;
        continue;
      }

      const { error } = await supabaseAdmin.from("growth_news").insert(newsItem);
      if (error) {
        console.error(`ニュース保存失敗 ${company.ticker}: ${error.message}`);
        result.failed += 1;
      } else {
        result.inserted += 1;
        insertedForCompany += 1;
      }

      if (insertedForCompany >= perCompany) break;
    }
  } catch (error) {
    console.error(`ニュース取得失敗 ${company.ticker}: ${error instanceof Error ? error.message : String(error)}`);
    result.failed += 1;
  }

  return result;
}

export function mergeNewsResults(results: NewsProcessResult[]): NewsProcessResult {
  return results.reduce(
    (total, item) => ({
      inserted: total.inserted + item.inserted,
      skipped: total.skipped + item.skipped,
      blocked: total.blocked + item.blocked,
      failed: total.failed + item.failed,
    }),
    { inserted: 0, skipped: 0, blocked: 0, failed: 0 }
  );
}
