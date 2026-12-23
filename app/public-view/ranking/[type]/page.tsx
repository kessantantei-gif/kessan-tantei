import GrowthRankingPage from "@/components/growth-ranking-page";
export { generateMetadata } from "@/components/growth-ranking-page";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

export default function PublicRanking({ params }: { params: Promise<{ type: string }> }) {
  return <GrowthRankingPage params={params} publicOnly />;
}
