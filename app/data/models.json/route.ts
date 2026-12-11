import { handlePublicModelsRequest } from "@/lib/api/public-json-response";

export async function GET(request: Request) {
  return handlePublicModelsRequest(request);
}
