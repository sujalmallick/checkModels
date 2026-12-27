import { sql, type SQLWrapper } from "drizzle-orm";

interface ExecutableTx {
  execute?: (query: SQLWrapper) => PromiseLike<unknown>;
}

/**
 * Acquires a transaction-scoped advisory lock namespaced by `model-write` and
 * `modelId`, serializing concurrent writers (sync, webhook, staging approval,
 * rollback) on the same model row.
 */
export async function lockModelWrite(tx: ExecutableTx, modelId: number): Promise<void> {
  if (typeof tx.execute !== "function") return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('model-write'), ${modelId})`);
}

/**
 * Acquires a transaction-scoped advisory lock namespaced by `model-slug` and
 * `slug`, serializing concurrent creation/lookup before a model ID exists.
 */
export async function lockModelSlugWrite(tx: ExecutableTx, slug: string): Promise<void> {
  if (typeof tx.execute !== "function") return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('model-slug'), hashtext(${slug}))`);
}
