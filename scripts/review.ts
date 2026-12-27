import { desc, eq } from "drizzle-orm";
import { createDbClient, type DbClient } from "@/lib/db";
import { stagingChanges } from "@/lib/db/schema";
import { approveStagedChange, rejectStagedChange } from "@/lib/db/staging-review";
import { triggerRemoteRevalidate } from "@/lib/sync/remote-revalidate";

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

const VALID_STATES = new Set(["pending", "approved", "rejected", "all"]);

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    const val = args[idx + 1];
    if (val && !val.startsWith("--")) {
      return val;
    }
    throw new Error(`Missing value for flag ${flag}.`);
  }
  return undefined;
}

async function listStaged(db: DbClient, stateFilter: string) {
  if (!VALID_STATES.has(stateFilter)) {
    throw new Error(`Invalid state filter "${stateFilter}". Use pending|approved|rejected|all.`);
  }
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
    if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) {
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
    if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) {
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

  throw new Error("Usage: npm run review -- <list|approve|reject> [args]");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
