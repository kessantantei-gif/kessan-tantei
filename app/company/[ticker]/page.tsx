import { auth } from "@/lib/clerk-server";
import { canViewAiAnalysis, consumeFreeAiUseIfNeeded } from "@/lib/pro-engine";
import { loadBoard } from "@/lib/company-board-data";
import CompanyReport from "@/components/company-report";
import CompanyBoard from "@/components/company-board";
export { generateMetadata } from "@/components/company-report";

export const dynamic = "force-dynamic";

async function loadViewer(ticker: string, companyName: string) {
  const { userId } = await auth();
  const detailPermission = await canViewAiAnalysis();

  if (detailPermission.allowed && !detailPermission.isPro) {
    await consumeFreeAiUseIfNeeded();
  }

  const { comments, boardSummary } = await loadBoard(ticker, userId);
  return {
    allowed: detailPermission.allowed,
    isPro: detailPermission.isPro,
    board: (
      <>
        <p className="mt-2 text-sm font-bold leading-6 text-slate-400">{boardSummary}</p>
        <CompanyBoard
          ticker={ticker}
          companyName={companyName}
          comments={comments}
          isLoggedIn={Boolean(userId)}
          currentUserId={userId}
        />
      </>
    ),
  };
}

export default function CompanyPage({ params }: { params: Promise<{ ticker: string }> }) {
  return <CompanyReport params={params} loadViewer={loadViewer} />;
}
