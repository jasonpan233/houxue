import { searchHongKongStocks } from "@/lib/hk-stock-search-server";
import type { HongKongStockSearchResponse } from "@/lib/types";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim() ?? "";

  if (!query) {
    const payload: HongKongStockSearchResponse = { items: [] };
    return Response.json(payload);
  }

  try {
    const items = await searchHongKongStocks(query);
    const payload: HongKongStockSearchResponse = { items };
    return Response.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "暂时无法搜索港股列表。";
    return jsonError(message, 502);
  }
}
