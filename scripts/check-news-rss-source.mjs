// GitHub-hosted-runner smoke test for the independent public Bing News RSS.
// This checks real network access from Actions (not Vercel) before release.
const query = '"トヨタ自動車" 7203 決算';
const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setlang=ja-JP`;

try {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "kessan-tantei-news-bot/2.1",
      Accept: "application/rss+xml, application/xml, text/xml",
    },
    signal: AbortSignal.timeout(15_000),
  });
  const xml = await response.text();
  const rssValid = /<rss(?:\s|>)/i.test(xml) && /<channel(?:\s|>)/i.test(xml);
  const itemCount = (xml.match(/<item(?:\s|>)/gi) ?? []).length;
  console.log(JSON.stringify({ provider: "Bing News", http: response.status, rssValid, itemCount }));
  if (!response.ok || !rssValid) {
    throw new Error(`Independent news RSS provider not available (HTTP ${response.status}, valid RSS=${rssValid})`);
  }
} catch (error) {
  console.error("News source probe failed:", error);
  process.exitCode = 1;
}
