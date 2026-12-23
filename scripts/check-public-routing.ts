// Install the same AsyncLocalStorage global as next start before loading matchers.
import "next/dist/server/node-environment-baseline";
import assert from "node:assert/strict";
import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { config } from "../proxy";
import { rankingDefinitions } from "../lib/rankings/definitions";
import { hasRankingCompanies, previewRanking, rankCompanies } from "../lib/rankings/engine";
import type { RankingCompany } from "../lib/rankings/types";

const routes = ["/", "/prime", "/standard", "/prime/ranking", "/standard/ranking?type=score",
  "/ranking/score", "/company/7203", "/company/460A"];
const matchesProxy = (url: string, headers: Record<string, string> = {}) =>
  matches({ config, url: "https://kessan-tantei.jp" + url, headers });

for (const path of routes) {
  assert.equal(matchesProxy(path), false, "anonymous proxy cost: " + path);
  // The Next test adapter builds the cookie header from the cookies map.
  assert.equal(matches({ config, url: "https://kessan-tantei.jp" + path,
    cookies: { "session-test": "1" } }), true, "cookie: " + path);
  assert.equal(matchesProxy(path, { authorization: "test" }), true, "authorization: " + path);
  assert.equal(matchesProxy(path, { "next-action": "test" }), true, "server action: " + path);
}
for (const url of ["/admin", "/admin/comments", "/api/admin/operations", "/api/pro-status",
  "/api/company/7203/pro-analysis", "/api/stripe/checkout", "/api/analytics/event",
  "/pricing", "/profile", "/updates", "/company/7203?__clerk_handshake=1"]) {
  assert.equal(matchesProxy(url), true, "missing auth proxy: " + url);
}
for (const url of ["/robots.txt", "/sitemap.xml", "/markets", "/companies/prime/2",
  "/_next/static/file.js", "/unknown", "/api/company/7203/ai-summary", "/api/company-search"]) {
  assert.equal(matchesProxy(url), false, "unexpected proxy: " + url);
}

const companies: RankingCompany[] = Array.from({ length: 50 }, (_, i) => ({
  ticker: i === 0 ? "6196" : String(1000 + i),
  company_name: "テスト" + i,
  score: i === 0 ? 100 : 75 + i % 12,
  danger_score: i % 30,
  risk_level: i % 7 === 3 ? "EXCLUDED" : "SAFE",
  financials: { revenue: 2e8 + i, assets: 4e8, operatingIncome: i % 3 ? 7e7 : -1e7,
    operatingCF: 4e7, equityRatio: i % 11, operatingMargin: 5 + i, grossProfit: 8e7 },
  history: [2023, 2024, 2025].map((year, j) => ({
    year, revenue: 2e8 + 1e7 * j * (i % 12), operatingIncome: i * 1e6,
    operatingCF: 3e7 + j * 100, grossProfit: 5e7 + j * i, netIncome: 2e7,
  })),
}));
for (const definition of rankingDefinitions) {
  for (const input of [[], companies, companies.slice().reverse()]) {
    const ranked = rankCompanies(input, definition);
    const preview = previewRanking(input, definition, 3);
    assert.equal(hasRankingCompanies(input, definition), ranked.length > 0, definition.slug);
    assert.equal(preview.count, ranked.length, definition.slug);
    assert.deepEqual(preview.rows, ranked.slice(0, 3).map(({ company, value }) => ({
      company: { ticker: company.ticker, company_name: company.company_name }, value,
    })), definition.slug);
    assert(!ranked.some(({ company }) => company.ticker === "6196" || company.risk_level === "EXCLUDED"));
  }
}
console.log("Proxy routing verified for public, credentialed and protected requests.");
console.log("Free counts and top 3 match the full engine for", rankingDefinitions.length, "rankings.");
