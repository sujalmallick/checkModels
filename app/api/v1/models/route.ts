import { handlePublicModelsRequest } from "@/lib/api/public-json-response";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = Object.fromEntries(searchParams.entries());
  return handlePublicModelsRequest(request, rawQuery);
}
