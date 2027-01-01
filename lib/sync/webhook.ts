import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { revalidateModelTags } from "@/lib/cache/tags";
import { lockModelSlugWrite, lockModelWrite } from "@/lib/db/locks";
import { createWriteDbClient } from "@/lib/db";
import {
  auditLog,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
  sources,
  stagingChanges,
} from "@/lib/db/schema";
import { formatPrice } from "@/lib/pricing";
import { stripControlChars, validateIngestionUrl } from "@/lib/security/sanitize";
import {
  SYNC_ALLOWED_HOSTS,
  areNullablePricesEqual,
  isSafeAutoPriceChange,
  parseNullablePriceNumber,
  syncLiveModels,
  type LiveSyncResult,
} from "@/lib/sync/live-sync";

export const WEBHOOK_MAX_AGE_SECONDS = 300;
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
export const MIN_WEBHOOK_SECRET_LENGTH = 32;

export class WebhookValidationError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = "WebhookValidationError";
  }
}

const NonNegativePriceSchema = z.number().finite().nonnegative().max(10_000);

export const WebhookTriggerPayloadSchema = z
  .object({
    event: z.literal("sync.trigger"),
    source: z.enum(["all", "openrouter", "artificialanalysis"]).default("all"),
  })
  .strict();

export const WebhookModelUpdatePayloadSchema = z
  .object({
    event: z.literal("model.update"),
    sourceUrl: z.string().min(1).max(500),
    sourcePublisher: z.string().trim().min(1).max(120),
    model: z
      .object({
        slug: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .regex(/^[a-z0-9-]+$/),
        companySlug: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .regex(/^[a-z0-9-]+$/)
          .optional(),
        name: z.string().trim().min(1).max(200).optional(),
        apiId: z.string().trim().min(1).max(200).optional(),
        inputPerMtok: NonNegativePriceSchema.nullable().optional(),
        outputPerMtok: NonNegativePriceSchema.nullable().optional(),
        cachedInputPerMtok: z.number().finite().nonnegative().max(10_000).nullable().optional(),
        contextTokens: z.number().int().min(512).max(10_000_000).nullable().optional(),
        maxOutputTokens: z.number().int().min(1).max(1_000_000).nullable().optional(),
        openWeights: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

export const WebhookPayloadSchema = z.discriminatedUnion("event", [
  WebhookTriggerPayloadSchema,
  WebhookModelUpdatePayloadSchema,
]);

export type WebhookPayload = z.infer<typeof WebhookPayloadSchema>;

export function signWebhookPayload(secret: string, timestampSec: number, rawBody: string): string {
  const digest = createHmac("sha256", secret).update(`${timestampSec}.${rawBody}`).digest("hex");
  return `sha256=${digest}`;
}

export function isStrongSecret(secret: string | undefined, minLength = 16): secret is string {
  if (!secret) return false;
  const trimmed = secret.trim();
  if (trimmed.length < minLength) return false;
  if (/replace[-_ ]?with|changeme|placeholder|example/i.test(trimmed)) return false;
  return true;
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a, "utf8").digest();
  const hashB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(hashA, hashB);
}

export function verifyWebhookSignature(params: {
  secret: string | undefined;
  signatureHeader: string | null;
  timestampHeader: string | null;
  rawBody: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  const secret = params.secret?.trim();
  if (!secret) {
    return { ok: false, reason: "missing_secret" };
  }
  if (!isStrongSecret(secret, MIN_WEBHOOK_SECRET_LENGTH)) {
    return { ok: false, reason: "weak_secret" };
  }
  if (!params.signatureHeader || !params.timestampHeader) {
    return { ok: false, reason: "missing_headers" };
  }

  const trimmedTs = params.timestampHeader.trim();
  if (!/^[1-9]\d*$/.test(trimmedTs)) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  const ts = Number(trimmedTs);
  if (!Number.isSafeInteger(ts) || ts <= 0) {
    return { ok: false, reason: "invalid_timestamp" };
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - ts) > WEBHOOK_MAX_AGE_SECONDS) {
    return { ok: false, reason: "expired_timestamp" };
  }

  const normalizedSig = params.signatureHeader.trim().toLowerCase();
  if (!/^sha256=[a-f0-9]{64}$/.test(normalizedSig)) {
    return { ok: false, reason: "malformed_signature" };
  }

  const expected = signWebhookPayload(secret, ts, params.rawBody);
  if (!constantTimeEqualStrings(normalizedSig, expected)) {
    return { ok: false, reason: "signature_mismatch" };
  }

  return { ok: true };
}

export interface WebhookModelUpdateResult {
  event: "model.update";
  slug: string;
  action: "auto_updated_price" | "staged_price" | "staged_model" | "filled_specs" | "no_change";
  revalidated: boolean;
}

export type WebhookProcessResult =
  ({ event: "sync.trigger" } & LiveSyncResult) | WebhookModelUpdateResult;

export async function processWebhookPayload(
  payload: WebhookPayload,
): Promise<WebhookProcessResult> {
  if (payload.event === "sync.trigger") {
    const result = await syncLiveModels({ source: payload.source, trigger: "webhook" });
    return { event: "sync.trigger", ...result };
  }

  // Validate source URL against SSRF / non-HTTPS allowlist before touching the DB
  let safeUrl: URL;
  try {
    safeUrl = validateIngestionUrl(payload.sourceUrl, SYNC_ALLOWED_HOSTS);
  } catch (err) {
    throw new WebhookValidationError(err instanceof Error ? err.message : "Invalid sourceUrl", 400);
  }
  const safePublisher = stripControlChars(payload.sourcePublisher).slice(0, 120);
  const now = new Date();
  const { slug } = payload.model;

  const { db, client } = createWriteDbClient();
  let action: WebhookModelUpdateResult["action"] = "no_change";
  let companySlugForCache = payload.model.companySlug ?? "openai";
  let shouldRevalidate = false;

  try {
    await db.transaction(async (tx) => {
      const existingSource = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(and(eq(sources.url, safeUrl.toString()), eq(sources.publisher, safePublisher)))
        .limit(1);

      let sourceId = existingSource[0]?.id ?? null;
      if (!sourceId) {
        const [insertedSource] = await tx
          .insert(sources)
          .values({
            url: safeUrl.toString(),
            publisher: safePublisher,
            title: `${safePublisher} webhook update`,
            fetchedAt: now,
          })
          .onConflictDoNothing()
          .returning({ id: sources.id });
        sourceId = insertedSource?.id ?? null;
        if (!sourceId) {
          const reselected = await tx
            .select({ id: sources.id })
            .from(sources)
            .where(and(eq(sources.url, safeUrl.toString()), eq(sources.publisher, safePublisher)))
            .limit(1);
          sourceId = reselected[0]?.id ?? null;
        }
      }
      if (!sourceId) {
        throw new Error("Unable to resolve source row for webhook update.");
      }

      // Serialize concurrent updates for the same model slug/ID across all writers
      await lockModelSlugWrite(
        tx as unknown as { execute?: (q: unknown) => Promise<unknown> },
        slug,
      );

      const [existingModel] = await tx
        .select({
          id: models.id,
          slug: models.slug,
          name: models.name,
          companyId: models.companyId,
          contextTokens: models.contextTokens,
          maxOutputTokens: models.maxOutputTokens,
        })
        .from(models)
        .where(eq(models.slug, slug))
        .limit(1);

      if (!existingModel) {
        if (!payload.model.companySlug) {
          throw new WebhookValidationError(
            `companySlug is required when staging new model "${slug}".`,
            400,
          );
        }
        const pending = await tx
          .select({ id: stagingChanges.id })
          .from(stagingChanges)
          .where(
            and(
              eq(stagingChanges.entity, "model"),
              eq(stagingChanges.state, "pending"),
              sql`${stagingChanges.payload}->>'slug' = ${slug}`,
            ),
          )
          .limit(1);

        if (!pending[0]) {
          await tx.insert(stagingChanges).values({
            entity: "model",
            entityId: null,
            payload: {
              slug,
              companySlug: payload.model.companySlug ?? null,
              name: payload.model.name ? stripControlChars(payload.model.name) : slug,
              apiId: payload.model.apiId ? stripControlChars(payload.model.apiId) : null,
              contextTokens: payload.model.contextTokens ?? null,
              maxOutputTokens: payload.model.maxOutputTokens ?? null,
              openWeights: Boolean(payload.model.openWeights),
              inputPerMtok:
                payload.model.inputPerMtok != null ? String(payload.model.inputPerMtok) : null,
              outputPerMtok:
                payload.model.outputPerMtok != null ? String(payload.model.outputPerMtok) : null,
              cachedInputPerMtok:
                payload.model.cachedInputPerMtok != null
                  ? String(payload.model.cachedInputPerMtok)
                  : null,
              sourceUrl: safeUrl.toString(),
              sourcePublisher: safePublisher,
              fetchedAt: now.toISOString(),
            },
            sourceId,
            confidence: "0.850",
            state: "pending",
          });
          action = "staged_model";
        }
        return;
      }

      await lockModelWrite(
        tx as unknown as { execute?: (q: unknown) => Promise<unknown> },
        existingModel.id,
      );

      const [companyRow] = await tx
        .select({ slug: companies.slug })
        .from(companies)
        .where(eq(companies.id, existingModel.companyId))
        .limit(1);
      if (companyRow?.slug) companySlugForCache = companyRow.slug;

      // Only fill missing specs when null; never overwrite curated model fields
      const specPatch: Partial<{ contextTokens: number; maxOutputTokens: number }> = {};
      if (existingModel.contextTokens === null && payload.model.contextTokens != null) {
        specPatch.contextTokens = payload.model.contextTokens;
      }
      if (existingModel.maxOutputTokens === null && payload.model.maxOutputTokens != null) {
        specPatch.maxOutputTokens = payload.model.maxOutputTokens;
      }
      if (Object.keys(specPatch).length > 0) {
        await tx.update(models).set(specPatch).where(eq(models.id, existingModel.id));
        action = "filled_specs";
        shouldRevalidate = true;
      }

      const hasIn = payload.model.inputPerMtok !== undefined;
      const hasOut = payload.model.outputPerMtok !== undefined;
      const hasCached = payload.model.cachedInputPerMtok !== undefined;
      if (hasIn || hasOut || hasCached) {
        const [activePrice] = await tx
          .select({
            id: prices.id,
            effectiveTo: prices.effectiveTo,
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
            cachedInputPerMtok: prices.cachedInputPerMtok,
          })
          .from(prices)
          .where(and(eq(prices.modelId, existingModel.id), isNull(prices.effectiveTo)))
          .orderBy(desc(prices.effectiveFrom), desc(prices.id))
          .limit(1);

        // Preserve existing fields when omitted from a partial webhook payload
        const nextIn = hasIn
          ? (payload.model.inputPerMtok ?? null)
          : parseNullablePriceNumber(activePrice?.inputPerMtok);
        const nextOut = hasOut
          ? (payload.model.outputPerMtok ?? null)
          : parseNullablePriceNumber(activePrice?.outputPerMtok);
        const nextCached = hasCached
          ? (payload.model.cachedInputPerMtok ?? null)
          : parseNullablePriceNumber(activePrice?.cachedInputPerMtok);

        const changed =
          !activePrice ||
          !areNullablePricesEqual(activePrice.inputPerMtok, nextIn) ||
          !areNullablePricesEqual(activePrice.outputPerMtok, nextOut) ||
          !areNullablePricesEqual(activePrice.cachedInputPerMtok, nextCached);

        if (changed) {
          const currentPair = activePrice
            ? {
                inputPerMtok: parseNullablePriceNumber(activePrice.inputPerMtok),
                outputPerMtok: parseNullablePriceNumber(activePrice.outputPerMtok),
                cachedInputPerMtok: parseNullablePriceNumber(activePrice.cachedInputPerMtok),
              }
            : null;
          const nextPair = {
            inputPerMtok: nextIn,
            outputPerMtok: nextOut,
            cachedInputPerMtok: nextCached,
          };

          if (isSafeAutoPriceChange(currentPair, nextPair)) {
            await tx
              .update(prices)
              .set({ effectiveTo: now })
              .where(and(eq(prices.modelId, existingModel.id), isNull(prices.effectiveTo)));

            const insertPriceRes = tx.insert(prices).values({
              modelId: existingModel.id,
              inputPerMtok: nextIn !== null ? String(nextIn) : null,
              outputPerMtok: nextOut !== null ? String(nextOut) : null,
              cachedInputPerMtok: nextCached !== null ? String(nextCached) : null,
              notes: "verified: webhook-sync",
              isPreferred: true,
              effectiveFrom: now,
              effectiveTo: null,
              lastCheckedAt: now,
              sourceId,
            });
            const insertedPriceRows =
              typeof (insertPriceRes as { returning?: unknown }).returning === "function"
                ? await (
                    insertPriceRes as {
                      returning: (cols: { id: typeof prices.id }) => Promise<Array<{ id: number }>>;
                    }
                  ).returning({ id: prices.id })
                : (await insertPriceRes, [] as Array<{ id: number }>);
            const newPriceId = insertedPriceRows[0]?.id ?? null;

            const hasInOutChange =
              currentPair === null ||
              currentPair.inputPerMtok !== nextPair.inputPerMtok ||
              currentPair.outputPerMtok !== nextPair.outputPerMtok;

            let changelogId: number | null = null;
            if (hasInOutChange) {
              const deltaText =
                currentPair?.inputPerMtok != null &&
                currentPair.outputPerMtok != null &&
                nextPair.inputPerMtok !== null &&
                nextPair.outputPerMtok !== null
                  ? `: ${formatPrice(currentPair.inputPerMtok)} / ${formatPrice(currentPair.outputPerMtok)} → ${formatPrice(nextPair.inputPerMtok)} / ${formatPrice(nextPair.outputPerMtok)}`
                  : "";

              const insertChangelogRes = tx.insert(changelog).values({
                modelId: existingModel.id,
                kind: "price",
                summary: `Webhook updated pricing for ${existingModel.name}${deltaText} (${safePublisher})`,
                happenedAt: now,
              });
              const insertedChangelogRows =
                typeof (insertChangelogRes as { returning?: unknown }).returning === "function"
                  ? await (
                      insertChangelogRes as {
                        returning: (cols: {
                          id: typeof changelog.id;
                        }) => Promise<Array<{ id: number }>>;
                      }
                    ).returning({ id: changelog.id })
                  : (await insertChangelogRes, [] as Array<{ id: number }>);
              changelogId = insertedChangelogRows[0]?.id ?? null;
            }

            if (newPriceId) {
              await tx.insert(publishSnapshots).values({
                stagingChangeId: null,
                modelId: existingModel.id,
                previousPriceId: activePrice?.id ?? null,
                previousEffectiveTo: activePrice?.effectiveTo ?? null,
                newPriceId,
                changelogId,
                snapshotData: {
                  slug,
                  name: existingModel.name,
                  source: safePublisher,
                  previous: currentPair,
                  next: nextPair,
                },
                createdBy: "webhook-sync",
              });
            }

            await tx.insert(auditLog).values({
              actorGithubId: "webhook-sync",
              action: "webhook_auto_approve_price",
              targetType: "model",
              targetId: String(existingModel.id),
              details: { slug, previous: currentPair, next: nextPair, source: safePublisher },
            });

            action = "auto_updated_price";
            shouldRevalidate = true;
          } else {
            const pendingPrice = await tx
              .select({ id: stagingChanges.id })
              .from(stagingChanges)
              .where(
                and(
                  eq(stagingChanges.entity, "price"),
                  eq(stagingChanges.state, "pending"),
                  sql`${stagingChanges.payload}->>'slug' = ${slug}`,
                ),
              )
              .limit(1);

            if (!pendingPrice[0]) {
              await tx.insert(stagingChanges).values({
                entity: "price",
                entityId: existingModel.id,
                payload: {
                  slug,
                  name: existingModel.name,
                  inputPerMtok: nextIn !== null ? String(nextIn) : null,
                  outputPerMtok: nextOut !== null ? String(nextOut) : null,
                  cachedInputPerMtok: nextCached !== null ? String(nextCached) : null,
                  reason: "webhook_price_jump_guardrail",
                  sourceUrl: safeUrl.toString(),
                  sourcePublisher: safePublisher,
                  fetchedAt: now.toISOString(),
                },
                sourceId,
                confidence: "0.750",
                state: "pending",
              });
              if (action === "no_change") {
                action = "staged_price";
              }
            }
          }
        }
      }
    });
  } finally {
    await client.end();
  }

  let revalidated = false;
  if (shouldRevalidate) {
    try {
      revalidateModelTags(companySlugForCache, slug);
      revalidated = true;
    } catch {
      // No incremental cache in unit-test environment
    }
  }

  return {
    event: "model.update",
    slug,
    action,
    revalidated,
  };
}
