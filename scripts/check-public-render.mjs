import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";

// Test the actual built app. Only read-only pages and anonymous requests.
const origin = "http://127.0.0.1:3218";
const app = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3218",
], { stdio: "inherit" });

async function read(path, headers = {}) {
  const response = await fetch(origin + path, { headers, redirect: "manual", signal: AbortSignal.timeout(45_000) });
  const body = await response.text();
  const cache = response.headers.get("x-nextjs-cache");
  const control = response.headers.get("cache-control") ?? "";
  console.log(path, response.status, cache, control, Buffer.byteLength(body));
  assert.equal(response.status, 200, path);
  assert(!body.includes('id="__next_error__"'), "render error on " + path);
  return { cache, control, body, headers: response.headers };
}

try {
  let up = false;
  for (let attempt = 0; attempt < 30 && !up; attempt++) {
    if (app.exitCode !== null) throw new Error("next start failed");
    up = await fetch(origin + "/robots.txt", { signal: AbortSignal.timeout(2500) })
      .then((r) => r.ok).catch(() => false);
    if (!up) await wait(500);
  }
  assert(up, "next start timed out");
  for (const [path, marker] of [
    ["/", "GROWTH MARKET / FINANCIAL SIGNALS"],
    ["/company/7203", "FINANCIAL SIGNALS / OFFICIAL DISCLOSURES"],
    ["/prime/ranking", "決算ランキング一覧"],
    ["/prime/ranking?type=score", "財務スコアランキング"],
    ["/standard/ranking?type=revenue", "売上高ランキング"],
    ["/ranking/score", "財務スコアランキング"],
  ]) {
    await read(path);
    const second = await read(path);
    assert.equal(second.cache, "HIT", "second public GET must hit ISR: " + path);
    assert(second.body.includes(marker), "expected content missing: " + path);
    assert(!second.headers.has("set-cookie"), "personal cookie in public response: " + path);
    if (path === "/company/7203") {
      assert(second.body.includes('href="https://kessan-tantei.jp/company/7203"'), "unexpected company canonical");
      assert(second.body.includes("警戒シグナルの内訳はPro限定です"));
      assert(!second.body.includes("clerk_user_id"), "personal data in public report");
    }
    if (path.includes("?type=")) {
      assert(second.body.includes("無料では上位"));
      assert(!second.body.includes("Proでは全件表示"));
    }
  }
  // A cookie-bearing request must never use the public output. A Google
  // inspection request is signed out by the existing proxy, without
  // requiring a real user, purchase, or Clerk development handshake in CI.
  const credentialed = await read("/company/7203", {
    cookie: "test=1", "user-agent": "Google-InspectionTool",
  });
  assert.match(credentialed.control, /private|no-store/);
  assert.notEqual(credentialed.cache, "HIT");
  assert.equal((await read("/company/7203")).cache, "HIT");
  console.log("Verified shared anonymous HTML and isolation for cookie-bearing traffic.");
} finally {
  if (app.exitCode === null) {
    app.kill("SIGTERM");
    await Promise.race([once(app, "exit"), wait(4000, undefined, { ref: false })]);
    if (app.exitCode === null) app.kill("SIGKILL");
  }
}
