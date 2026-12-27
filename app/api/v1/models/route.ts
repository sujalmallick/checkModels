import { handlePublicModelsRequest, hasDuplicateQueryParams } from "@/lib/api/public-json-response";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (hasDuplicateQueryParams(searchParams)) {
    return NextResponse.json(
      { error: { code: "invalid_query", message: "Duplicate query parameters are not allowed." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const rawQuery = Object.fromEntries(searchParams.entries());
  return handlePublicModelsRequest(request, rawQuery);
}
