import { desc, eq } from "drizzle-orm";
import { createDbClient, type DbClient } from "@/lib/db";
import { stagingChanges } from "@/lib/db/schema";
import { approveStagedChange, rejectStagedChange } from "@/lib/db/staging-review";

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

async function triggerRemoteRevalidate() {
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
  }
}

async function main() {
  const writeUrl = assertCliRuntime();
  const [command = "list", arg1, ...rest] = process.argv.slice(2);

  if (command === "list") {
    const { db, client } = createDbClient(writeUrl);
    try {
      await listStaged(db, arg1 ?? "pending");
    } finally {
      await client.end();
    }
    return;
  }

  if (command === "approve") {
    const id = Number(arg1);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error("Usage: review approve <id> [--kind ...] [--tier ...]");
    }
    await approveStagedChange({
      id,
      actorGithubId: "local-cli",
      kind: parseFlag(rest, "--kind"),
      tier: parseFlag(rest, "--tier"),
    });
    await triggerRemoteRevalidate();
    console.log(`Approved staging_change #${id}.`);
    return;
  }

  if (command === "reject") {
    const id = Number(arg1);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error("Usage: review reject <id> [--reason ...]");
    }
    await rejectStagedChange({
      id,
      actorGithubId: "local-cli",
      reason: parseFlag(rest, "--reason"),
    });
    console.log(`Rejected staging_change #${id}.`);
    return;
  }

  console.log("Usage: npm run review -- <list|approve|reject> [args]");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
