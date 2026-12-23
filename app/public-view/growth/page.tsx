import GrowthHomePage from "@/app/growth-home";
import MarketDirectoryCallout from "@/components/market-directory-callout";
export { metadata } from "@/app/page";

export const revalidate = 300;

export default function GrowthMarketHomePage() {
  return (
    <>
      <GrowthHomePage publicOnly />
      <MarketDirectoryCallout marketSlug="growth" />
    </>
  );
}
