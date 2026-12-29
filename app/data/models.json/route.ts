import { handlePublicModelsRequest } from "@/lib/api/public-json-response";

// Kept as a 200 JSON endpoint (rather than a 308 redirect) for backward
// compatibility with existing consumers and tests/phase4-api.test.ts.
export async function GET(request: Request) {
  return handlePublicModelsRequest(request);
}
