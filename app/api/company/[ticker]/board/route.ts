import { loadBoard } from "@/lib/company-board-data";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const headers = { "Cache-Control": "private, no-store" };
  if (!/^[0-9A-Z]{4}$/.test(ticker)) return new Response(null, { status: 404, headers });
  try {
    return Response.json(await loadBoard(ticker, null), { headers });
  } catch {
    return Response.json({ error: "board_unavailable" }, { status: 503, headers });
  }
}
