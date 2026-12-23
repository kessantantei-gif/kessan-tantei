import GrowthRankingPage from "@/components/growth-ranking-page";
export { generateMetadata } from "@/components/growth-ranking-page";

export const dynamic = "force-dynamic";

export default function RankingPage({ params }: { params: Promise<{ type: string }> }) {
  return <GrowthRankingPage params={params} />;
}
