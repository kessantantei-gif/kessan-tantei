import MarketBuildingPage from "@/components/market-building-page";
import MarketDirectoryCallout from "@/components/market-directory-callout";
export { metadata } from "@/app/standard/page";

export const revalidate = 300;

export default function StandardMarketPage() {
  return (
    <>
      <MarketBuildingPage publicOnly marketSlug="standard" />
      <MarketDirectoryCallout marketSlug="standard" />
    </>
  );
}
