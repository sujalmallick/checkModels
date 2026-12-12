import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { adminJsonResponse, requireAdminRequest } from "@/lib/admin/http";
import { approveStagingChange, rejectStagingChange } from "@/lib/admin/publish";
import { createDbClient } from "@/lib/db";
import { auditLog, publishSnapshots, stagingChanges } from "@/lib/db/schema";

const StagingMutationSchema = z
  .object({
    action: z.enum(["approve", "reject"]),
    stagingChangeId: z.number().int().positive(),
    reason: z.string().max(240).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const gate = await requireAdminRequest(request);
  if (!gate.ok) return gate.response;

  const { db, client } = createDbClient();
  try {
    const [pending, snapshots, logs] = await Promise.all([
      db
        .select()
        .from(stagingChanges)
        .where(eq(stagingChanges.state, "pending"))
        .orderBy(desc(stagingChanges.createdAt))
        .limit(50),
      db.select().from(publishSnapshots).orderBy(desc(publishSnapshots.createdAt)).limit(25),
      db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(50),
    ]);

    return adminJsonResponse({ pending, snapshots, logs });
  } catch (err) {
    console.error("Admin staging GET error:", err);
    return adminJsonResponse(
      { error: { code: "db_error", message: "Failed to load admin queue." } },
      500,
    );
  } finally {
    await client.end();
  }
}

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

  const parsed = StagingMutationSchema.safeParse(body);
  if (!parsed.success) {
    return adminJsonResponse(
      { error: { code: "invalid_payload", message: "Invalid staging action payload." } },
      400,
    );
  }

  const { db, client } = createDbClient();
  try {
    if (parsed.data.action === "approve") {
      const result = await approveStagingChange(db, {
        stagingChangeId: parsed.data.stagingChangeId,
        actorGithubId: gate.githubId,
      });
      return adminJsonResponse({ ok: true, result });
    }

    const result = await rejectStagingChange(db, {
      stagingChangeId: parsed.data.stagingChangeId,
      actorGithubId: gate.githubId,
      reason: parsed.data.reason,
    });
    return adminJsonResponse({ ok: true, result });
  } catch (err) {
    console.error("Admin staging POST error:", err);
    return adminJsonResponse(
      { error: { code: "action_failed", message: "Could not process staging change." } },
      400,
    );
  } finally {
    await client.end();
  }
}
