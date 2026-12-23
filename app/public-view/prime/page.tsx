import MarketBuildingPage from "@/components/market-building-page";
import MarketDirectoryCallout from "@/components/market-directory-callout";
export { metadata } from "@/app/prime/page";

export const revalidate = 300;

export default function PrimeMarketPage() {
  return (
    <>
      <MarketBuildingPage publicOnly marketSlug="prime" />
      <MarketDirectoryCallout marketSlug="prime" />
    </>
  );
}
