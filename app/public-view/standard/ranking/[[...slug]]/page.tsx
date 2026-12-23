import { notFound } from "next/navigation";
import MarketRankingPage from "@/components/market-ranking-page";
export { metadata } from "@/app/standard/ranking/page";

export const revalidate = 1800;

export function generateStaticParams() {
  return [];
}

export default async function PublicRanking({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug } = await params;
  if (slug && slug.length > 1) notFound();
  return <MarketRankingPage marketSlug="standard" rankingSlug={slug?.[0]} publicOnly />;
}
