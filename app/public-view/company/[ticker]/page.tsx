import CompanyReport from "@/components/company-report";
export { generateMetadata } from "@/components/company-report";

// On-demand ISR avoids thousands of database queries at deploy time.
export const revalidate = 300;

export function generateStaticParams() {
  return [];
}

export default function PublicCompany({ params }: { params: Promise<{ ticker: string }> }) {
  return <CompanyReport params={params} />;
}
