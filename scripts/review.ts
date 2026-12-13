import { and, desc, eq, isNull } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createDbClient, type DbClient } from "@/lib/db";
import {
  auditLog,
  benchmarks,
  changelog,
  companies,
  models,
  prices,
  scores,
  sources,
  stagingChanges,
} from "@/lib/db/schema";

const ALLOWED_KINDS = new Set(["chat", "reasoning", "safety", "image", "voice", "search"]);

function assertCliRuntime(): string {
  if (process.env.NEXT_RUNTIME) {
    throw new Error("scripts/review.ts must never run inside the web runtime.");
  }
  const writeUrl = process.env.DATABASE_WRITE_URL?.trim();
  if (!writeUrl || writeUrl.includes("replace-with")) {
    throw new Error("DATABASE_WRITE_URL is required (never falls back to DATABASE_URL).");
  }
  return writeUrl;
}

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

async function getOrCreateSource(
  tx: DbClient,
  url: string,
  publisher: string,
  title: string,
  fetchedAt: Date,
): Promise<number> {
  const existing = await tx
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.url, url), eq(sources.publisher, publisher)))
    .limit(1);
  if (existing[0]) return existing[0].id;

  const [inserted] = await tx
    .insert(sources)
    .values({ url, publisher, title, fetchedAt })
    .returning({ id: sources.id });
  if (!inserted) throw new Error(`Failed to insert source: ${url}`);
  return inserted.id;
}

async function listStaged(db: DbClient, stateFilter: string) {
  const query =
    stateFilter === "all"
      ? db.select().from(stagingChanges).orderBy(desc(stagingChanges.id)).limit(100)
      : db
          .select()
          .from(stagingChanges)
          .where(eq(stagingChanges.state, stateFilter as "pending" | "approved" | "rejected"))
          .orderBy(desc(stagingChanges.id))
          .limit(100);

  const rows = await query;
  if (rows.length === 0) {
    console.log(`No staging_changes found (filter=${stateFilter}).`);
    return;
  }

  for (const r of rows) {
    const p = r.payload as Record<string, unknown>;
    console.log(
      `#${r.id} [${r.state}] ${r.entity} | ${String(p.slug ?? "?")} (${String(p.name ?? "")}) | conf=${r.confidence ?? "-"} | src=${String(p.sourcePublisher ?? "")}`,
    );
  }
}

async function approveStaged(db: DbClient, id: number, kind?: string, tier?: string) {
  if (kind && !ALLOWED_KINDS.has(kind)) {
    throw new Error(`Invalid --kind "${kind}". Allowed: ${Array.from(ALLOWED_KINDS).join(", ")}`);
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(stagingChanges)
      .where(eq(stagingChanges.id, id))
      .limit(1);

    if (!row) throw new Error(`Staging change #${id} not found.`);
    if (row.state !== "pending") {
      throw new Error(`Staging change #${id} is already ${row.state}.`);
    }

    const payload = row.payload as Record<string, unknown>;
    const slug = String(payload.slug ?? "");
    const name = String(payload.name ?? slug);
    const sourceUrl = String(payload.sourceUrl ?? "https://openrouter.ai/api/v1/models");
    const sourcePublisher = String(payload.sourcePublisher ?? "OpenRouter");
    const fetchedAt = payload.fetchedAt ? new Date(String(payload.fetchedAt)) : now;

    const sourceId = await getOrCreateSource(
      tx as unknown as DbClient,
      sourceUrl,
      sourcePublisher,
      `${name} (${sourcePublisher})`,
      fetchedAt,
    );

    let targetModelId = row.entityId;

    if (row.entity === "model") {
      const companySlug = String(payload.companySlug ?? "");
      const [company] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.slug, companySlug))
        .limit(1);
      if (!company) {
        throw new Error(`Company "${companySlug}" not found for staged model "${slug}".`);
      }

      const [existingModel] = await tx
        .select({ id: models.id })
        .from(models)
        .where(eq(models.slug, slug))
        .limit(1);

      if (existingModel) {
        targetModelId = existingModel.id;
      } else {
        const [insertedModel] = await tx
          .insert(models)
          .values({
            companyId: company.id,
            slug,
            name,
            family: kind ?? null,
            apiId: payload.apiId ? String(payload.apiId) : null,
            tier: tier ?? "Reviewed",
            modalitiesIn: Array.isArray(payload.modalitiesIn)
              ? (payload.modalitiesIn as string[])
              : ["text"],
            modalitiesOut: Array.isArray(payload.modalitiesOut)
              ? (payload.modalitiesOut as string[])
              : ["text"],
            contextTokens:
              typeof payload.contextTokens === "number" ? payload.contextTokens : null,
            maxOutputTokens:
              typeof payload.maxOutputTokens === "number" ? payload.maxOutputTokens : null,
            openWeights: Boolean(payload.openWeights),
            releasedAt: payload.releasedAt ? new Date(String(payload.releasedAt)) : null,
            status: "active",
          })
          .returning({ id: models.id });

        if (!insertedModel) throw new Error(`Failed to insert model ${slug}`);
        targetModelId = insertedModel.id;
      }

      await tx.insert(changelog).values({
        modelId: targetModelId,
        kind: "release",
        summary: `Approved ${name} (${sourcePublisher})`,
        happenedAt: now,
      });
    }

    if (
      targetModelId &&
      (row.entity === "model" || row.entity === "price") &&
      (payload.inputPerMtok != null || payload.outputPerMtok != null)
    ) {
      await tx
        .update(prices)
        .set({ effectiveTo: now })
        .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)));

      await tx.insert(prices).values({
        modelId: targetModelId,
        inputPerMtok: payload.inputPerMtok != null ? String(payload.inputPerMtok) : null,
        outputPerMtok: payload.outputPerMtok != null ? String(payload.outputPerMtok) : null,
        cachedInputPerMtok:
          payload.cachedInputPerMtok != null ? String(payload.cachedInputPerMtok) : null,
        isPreferred: true,
        effectiveFrom: now,
        effectiveTo: null,
        sourceId,
      });

      if (row.entity === "price") {
        await tx.insert(changelog).values({
          modelId: targetModelId,
          kind: "price",
          summary: `Updated pricing for ${name} (${sourcePublisher})`,
          happenedAt: now,
        });
      }
    }

    if (targetModelId && payload.aaScores && typeof payload.aaScores === "object") {
      const aa = payload.aaScores as Record<string, unknown>;
      const pairs: Array<[string, string, unknown]> = [
        ["aa-intelligence-index", "Artificial Analysis Intelligence Index", aa.intelligenceIndex],
        ["aa-coding-index", "Artificial Analysis Coding Index", aa.codingIndex],
        ["aa-agentic-index", "Artificial Analysis Agentic Index", aa.agenticIndex],
      ];
      for (const [bSlug, bName, val] of pairs) {
        if (typeof val !== "number") continue;
        let [bench] = await tx
          .select({ id: benchmarks.id })
          .from(benchmarks)
          .where(eq(benchmarks.slug, bSlug))
          .limit(1);
        if (!bench) {
          const [insertedBench] = await tx
            .insert(benchmarks)
            .values({
              slug: bSlug,
              name: bName,
              publisher: "Artificial Analysis",
              kind: "independent",
              url: "https://artificialanalysis.ai",
            })
            .returning({ id: benchmarks.id });
          bench = insertedBench;
        }
        if (bench) {
          await tx.insert(scores).values({
            modelId: targetModelId,
            benchmarkId: bench.id,
            valueText: String(val),
            valueNum: String(val),
            unit: "index",
            isPreferred: true,
            measuredAt: aa.measuredAt ? new Date(String(aa.measuredAt)) : now,
            sourceId,
          });
        }
      }
    }

    await tx
      .update(stagingChanges)
      .set({ state: "approved" })
      .where(eq(stagingChanges.id, id));

    await tx.insert(auditLog).values({
      actorGithubId: "local-cli",
      action: "approve",
      targetType: "staging_change",
      targetId: String(id),
      details: { entity: row.entity, slug, kind: kind ?? null, tier: tier ?? null, modelId: targetModelId },
    });
  });

  const revalidateUrl = process.env.REVALIDATE_URL?.trim();
  const revalidateSecret = process.env.REVALIDATE_SECRET?.trim();
  if (revalidateUrl && revalidateSecret) {
    const res = await fetch(revalidateUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${revalidateSecret}` },
    });
    if (!res.ok) {
      console.warn(`Cache revalidation endpoint returned HTTP ${res.status}.`);
    }
  } else {
    try {
      revalidateTag(MODELS_PUBLIC_TAG, "max");
    } catch {
      // Outside Next.js server runtime; set REVALIDATE_URL + REVALIDATE_SECRET to refresh deployed cache.
    }
  }
  console.log(`Approved staging_change #${id}.`);
}

async function rejectStaged(db: DbClient, id: number, reason?: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(stagingChanges)
      .where(eq(stagingChanges.id, id))
      .limit(1);
    if (!row) throw new Error(`Staging change #${id} not found.`);
    if (row.state !== "pending") {
      throw new Error(`Staging change #${id} is already ${row.state}.`);
    }

    await tx
      .update(stagingChanges)
      .set({ state: "rejected" })
      .where(eq(stagingChanges.id, id));

    await tx.insert(auditLog).values({
      actorGithubId: "local-cli",
      action: "reject",
      targetType: "staging_change",
      targetId: String(id),
      details: { entity: row.entity, reason: reason ?? null },
    });
  });

  console.log(`Rejected staging_change #${id}.`);
}

async function main() {
  const writeUrl = assertCliRuntime();
  const [command = "list", arg1, ...rest] = process.argv.slice(2);
  const { db, client } = createDbClient(writeUrl);

  try {
    if (command === "list") {
      await listStaged(db, arg1 ?? "pending");
    } else if (command === "approve") {
      const id = Number(arg1);
      if (!Number.isInteger(id) || id <= 0) throw new Error("Usage: review approve <id> [--kind ...] [--tier ...]");
      await approveStaged(db, id, parseFlag(rest, "--kind"), parseFlag(rest, "--tier"));
    } else if (command === "reject") {
      const id = Number(arg1);
      if (!Number.isInteger(id) || id <= 0) throw new Error("Usage: review reject <id> [--reason ...]");
      await rejectStaged(db, id, parseFlag(rest, "--reason"));
    } else {
      console.log("Usage: npm run review -- <list|approve|reject> [args]");
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
