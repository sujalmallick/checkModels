import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { SubpageHeader } from "@/components/SubpageHeader";
import {
  AdminQueueClient,
  type AdminAuditItem,
  type AdminSnapshotItem,
  type AdminStagingItem,
} from "@/components/AdminQueueClient";
import { verifyAdminSession } from "@/lib/auth";
import { createDbClient } from "@/lib/db";
import { auditLog, publishSnapshots, stagingChanges } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin — checkModels",
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const authResult = await verifyAdminSession();

  if (!authResult.ok) {
    return (
      <div className="min-h-screen bg-[var(--paper)]">
        <SubpageHeader />
        <main className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)]">
            Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-[var(--mute)]">{authResult.message}</p>
          <Link
            href="/api/auth/signin/github"
            prefetch={false}
            className="mt-6 inline-flex rounded-full bg-[var(--ink)] px-5 py-2.5 text-xs font-medium text-[var(--paper)]"
          >
            Sign in with GitHub
          </Link>
        </main>
      </div>
    );
  }

  let pending: AdminStagingItem[] = [];
  let snapshots: AdminSnapshotItem[] = [];
  let logs: AdminAuditItem[] = [];

  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("replace-with")) {
    const { db, client } = createDbClient();
    try {
      const [pRows, sRows, lRows] = await Promise.all([
        db
          .select()
          .from(stagingChanges)
          .where(eq(stagingChanges.state, "pending"))
          .orderBy(desc(stagingChanges.createdAt))
          .limit(50),
        db.select().from(publishSnapshots).orderBy(desc(publishSnapshots.createdAt)).limit(25),
        db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(50),
      ]);

      pending = pRows.map((r) => ({
        id: r.id,
        entity: r.entity,
        entityId: r.entityId,
        payload: r.payload,
        confidence: r.confidence,
        state: r.state,
        createdAt: r.createdAt.toISOString(),
      }));
      snapshots = sRows.map((r) => ({
        id: r.id,
        modelId: r.modelId,
        snapshotData: r.snapshotData,
        createdBy: r.createdBy,
        rolledBackAt: r.rolledBackAt ? r.rolledBackAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      }));
      logs = lRows.map((r) => ({
        id: r.id,
        actorGithubId: r.actorGithubId,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        createdAt: r.createdAt.toISOString(),
      }));
    } catch (err) {
      console.warn("Admin page DB load failed:", err instanceof Error ? err.message : err);
    } finally {
      await client.end();
    }
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <SubpageHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <AdminQueueClient
          githubId={authResult.githubId}
          initialPending={pending}
          initialSnapshots={snapshots}
          initialLogs={logs}
        />
      </main>
    </div>
  );
}
