"use client";

import { useEffect, useRef, useState } from "react";
import CompanyBoard, { type BoardComment } from "@/components/company-board";

type PublicBoard = { comments: BoardComment[]; boardSummary: string };

export default function PublicCompanyBoard({
  ticker,
  companyName,
}: {
  ticker: string;
  companyName: string;
}) {
  const target = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<PublicBoard | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let observer: IntersectionObserver | undefined;
    let started = false;
    async function load() {
      if (started || controller.signal.aborted) return;
      started = true;
      observer?.disconnect();
      try {
        const response = await fetch(`/api/company/${encodeURIComponent(ticker)}/board`, {
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("board_unavailable");
        const data: PublicBoard = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult("error");
      }
    }
    if (target.current && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load();
      }, { rootMargin: "500px" });
      observer.observe(target.current);
    } else {
      void load();
    }
    return () => {
      observer?.disconnect();
      controller.abort();
    };
  }, [ticker, attempt]);

  return (
    <div ref={target} className="min-h-16">
      {result === "error" ? (
        <button type="button" className="mt-2 text-sm text-cyan-300"
          onClick={() => { setResult(null); setAttempt((value) => value + 1); }}>
          コメントを取得できませんでした。再読み込み
        </button>
      ) : result ? (
        <>
          <p className="mt-2 text-sm font-bold leading-6 text-slate-400">{result.boardSummary}</p>
          <CompanyBoard ticker={ticker} companyName={companyName}
            comments={result.comments} isLoggedIn={false} currentUserId={null} />
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-400" role="status">コメントを読み込んでいます…</p>
      )}
    </div>
  );
}
