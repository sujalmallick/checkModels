import { adminJsonResponse, requireAdminRequest } from "@/lib/admin/http";
import { createDbClient } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";
import { syncLiveModels } from "@/lib/sync/live-sync";

export async function POST(request: Request) {
  const gate = await requireAdminRequest(request, { checkOrigin: true });
  if (!gate.ok) return gate.response;

  try {
    const result = await syncLiveModels({ revalidate: true });
    const { db, client } = createDbClient();
    try {
      await db.insert(auditLog).values({
        actorGithubId: gate.githubId,
        action: "sync",
        targetType: "live_sync",
        targetId: result.syncedAt,
        details: {
          modelsSynced: result.modelsSynced,
          aaMatched: result.aaMatched,
          aaVersion: result.aaVersion,
        },
      });
    } finally {
      await client.end();
    }
    return adminJsonResponse({ ok: true, result });
  } catch (err) {
    console.error("Admin manual sync error:", err);
    return adminJsonResponse(
      { error: { code: "sync_failed", message: "Live model sync failed." } },
      500,
    );
  }
}
