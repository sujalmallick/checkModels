import { z } from "zod";
import { adminJsonResponse, requireAdminRequest } from "@/lib/admin/http";
import { rollbackPublishSnapshot } from "@/lib/admin/publish";
import { createDbClient } from "@/lib/db";

const RollbackSchema = z
  .object({
    snapshotId: z.number().int().positive(),
  })
  .strict();

export async function POST(request: Request) {
  const gate = await requireAdminRequest(request, { checkOrigin: true });
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJsonResponse(
      { error: { code: "invalid_json", message: "Invalid JSON body." } },
      400,
    );
  }

  const parsed = RollbackSchema.safeParse(body);
  if (!parsed.success) {
    return adminJsonResponse(
      { error: { code: "invalid_payload", message: "Invalid snapshotId." } },
      400,
    );
  }

  const { db, client } = createDbClient();
  try {
    const result = await rollbackPublishSnapshot(db, {
      snapshotId: parsed.data.snapshotId,
      actorGithubId: gate.githubId,
    });
    return adminJsonResponse({ ok: true, result });
  } catch (err) {
    console.error("Admin rollback POST error:", err);
    return adminJsonResponse(
      { error: { code: "rollback_failed", message: "Could not roll back snapshot." } },
      400,
    );
  } finally {
    await client.end();
  }
}
