import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/lib/db/schema";
import { auditLog, companies, models } from "@/lib/db/schema";

const FROM_SLUG = "alibaba-qwen";
const TO_SLUG = "qwen";

async function main() {
  const mode = process.argv[2] ?? "--dry-run";
  const dbUrl = (process.env.DATABASE_WRITE_URL ?? process.env.DATABASE_URL)?.trim();
  if (!dbUrl || dbUrl.includes("replace-with")) {
    throw new Error("DATABASE_WRITE_URL or DATABASE_URL is required.");
  }

  const client = postgres(dbUrl, { max: 1, connect_timeout: 20 });
  const db = drizzle(client, { schema });
  try {
    if (mode === "--rollback") {
      const auditId = Number(process.argv[3]);
      if (!Number.isInteger(auditId) || auditId <= 0) {
        throw new Error("Usage: tsx scripts/merge-company.ts --rollback <audit_log_id>");
      }
      await db.transaction(async (tx) => {
        const [entry] = await tx
          .select()
          .from(auditLog)
          .where(eq(auditLog.id, auditId))
          .limit(1);
        if (!entry || entry.action !== "merge_company") {
          throw new Error(`Audit log #${auditId} is not a merge_company snapshot.`);
        }
        const details = entry.details as {
          fromCompany: { slug: string; name: string; website: string | null; blurb: string | null; sortOrder: number };
          movedModelIds: number[];
        };
        const [restored] = await tx
          .insert(companies)
          .values(details.fromCompany)
          .onConflictDoUpdate({
            target: companies.slug,
            set: details.fromCompany,
          })
          .returning({ id: companies.id });
        if (!restored) throw new Error("Failed to restore company");

        if (details.movedModelIds.length > 0) {
          await tx
            .update(models)
            .set({ companyId: restored.id })
            .where(inArray(models.id, details.movedModelIds));
        }

        await tx.insert(auditLog).values({
          actorGithubId: "local-cli",
          action: "rollback_merge_company",
          targetType: "company",
          targetId: details.fromCompany.slug,
          details: { rolledBackAuditId: auditId, restoredCompanyId: restored.id },
        });
      });
      console.log("Rollback complete.");
      return;
    }

    const [fromComp] = await db
      .select()
      .from(companies)
      .where(eq(companies.slug, FROM_SLUG))
      .limit(1);
    const [toComp] = await db
      .select()
      .from(companies)
      .where(eq(companies.slug, TO_SLUG))
      .limit(1);

    if (!fromComp) {
      console.log(`Company "${FROM_SLUG}" not found (already merged).`);
      return;
    }
    if (!toComp) {
      throw new Error(`Canonical company "${TO_SLUG}" not found.`);
    }

    const affectedModels = await db
      .select({ id: models.id, slug: models.slug, name: models.name })
      .from(models)
      .where(eq(models.companyId, fromComp.id));

    console.log(
      `[DRY-RUN=${mode === "--dry-run"}] Merge "${FROM_SLUG}" (id=${fromComp.id}) -> "${TO_SLUG}" (id=${toComp.id})`,
    );
    console.log(
      `Models to reassign (${affectedModels.length}): ${affectedModels.map((m) => m.slug).join(", ")}`,
    );

    if (mode !== "--apply") {
      console.log("Dry-run complete. Re-run with --apply to execute.");
      return;
    }

    const auditId = await db.transaction(async (tx) => {
      const movedModelIds = affectedModels.map((m) => m.id);
      if (movedModelIds.length > 0) {
        await tx
          .update(models)
          .set({ companyId: toComp.id })
          .where(eq(models.companyId, fromComp.id));
      }

      const remaining = await tx
        .select({ id: models.id })
        .from(models)
        .where(eq(models.companyId, fromComp.id));
      if (remaining.length > 0) {
        throw new Error(`Aborting: ${remaining.length} models still reference ${FROM_SLUG}.`);
      }

      await tx.delete(companies).where(eq(companies.id, fromComp.id));

      const [auditRow] = await tx
        .insert(auditLog)
        .values({
          actorGithubId: "local-cli",
          action: "merge_company",
          targetType: "company",
          targetId: TO_SLUG,
          details: {
            from: FROM_SLUG,
            to: TO_SLUG,
            fromCompany: {
              slug: fromComp.slug,
              name: fromComp.name,
              website: fromComp.website,
              blurb: fromComp.blurb,
              sortOrder: fromComp.sortOrder,
            },
            movedModelIds,
          },
        })
        .returning({ id: auditLog.id });

      return auditRow?.id ?? null;
    });

    console.log(`Merged "${FROM_SLUG}" -> "${TO_SLUG}". Rollback audit_log id=${auditId}`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
