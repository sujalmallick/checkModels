import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { MODELS_PUBLIC_TAG, revalidateModelTags } from "@/lib/cache/tags";
import { createWriteDbClient } from "@/lib/db";
import {
  auditLog,
  changelog,
  companies,
  models,
  prices,
  sources,
  stagingChanges,
} from "@/lib/db/schema";
import { stripControlChars, validateIngestionUrl } from "@/lib/security/sanitize";
import {
  SYNC_ALLOWED_HOSTS,
  isSafeAutoPriceChange,
  syncLiveModels,
  type LiveSyncResult,
} from "@/lib/sync/live-sync";

export const WEBHOOK_MAX_AGE_SECONDS = 300;
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

const NonNegativePriceSchema = z.number().finite().positive().max(10_000);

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
  if (!params.signatureHeader || !params.timestampHeader) {
    return { ok: false, reason: "missing_headers" };
  }

  const ts = Number(params.timestampHeader.trim());
  if (!Number.isInteger(ts) || ts <= 0) {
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
  const a = Buffer.from(normalizedSig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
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
    const result = await syncLiveModels({ source: payload.source });
    return { event: "sync.trigger", ...result };
  }

  // Validate source URL against SSRF / non-HTTPS allowlist before touching the DB
  const safeUrl = validateIngestionUrl(payload.sourceUrl, SYNC_ALLOWED_HOSTS);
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
        .where(eq(sources.url, safeUrl.toString()))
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
          .returning({ id: sources.id });
        sourceId = insertedSource?.id ?? null;
      }
      if (!sourceId) {
        throw new Error("Unable to resolve source row for webhook update.");
      }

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

      const nextIn = payload.model.inputPerMtok ?? null;
      const nextOut = payload.model.outputPerMtok ?? null;
      if (nextIn !== null || nextOut !== null) {
        const [activePrice] = await tx
          .select({
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
          })
          .from(prices)
          .where(and(eq(prices.modelId, existingModel.id), isNull(prices.effectiveTo)))
          .limit(1);

        const changed =
          !activePrice ||
          Number(activePrice.inputPerMtok ?? -1) !== Number(nextIn ?? -1) ||
          Number(activePrice.outputPerMtok ?? -1) !== Number(nextOut ?? -1);

        if (changed) {
          const currentPair = activePrice
            ? {
                inputPerMtok:
                  activePrice.inputPerMtok !== null ? Number(activePrice.inputPerMtok) : null,
                outputPerMtok:
                  activePrice.outputPerMtok !== null ? Number(activePrice.outputPerMtok) : null,
              }
            : null;
          const nextPair = { inputPerMtok: nextIn, outputPerMtok: nextOut };

          if (isSafeAutoPriceChange(currentPair, nextPair)) {
            await tx
              .update(prices)
              .set({ effectiveTo: now })
              .where(and(eq(prices.modelId, existingModel.id), isNull(prices.effectiveTo)));

            await tx.insert(prices).values({
              modelId: existingModel.id,
              inputPerMtok: nextIn !== null ? String(nextIn) : null,
              outputPerMtok: nextOut !== null ? String(nextOut) : null,
              cachedInputPerMtok:
                payload.model.cachedInputPerMtok != null
                  ? String(payload.model.cachedInputPerMtok)
                  : null,
              notes: "verified: webhook-sync",
              isPreferred: true,
              effectiveFrom: now,
              effectiveTo: null,
              sourceId,
            });

            await tx.insert(changelog).values({
              modelId: existingModel.id,
              kind: "price",
              summary: `Webhook updated pricing for ${existingModel.name} (${safePublisher})`,
              happenedAt: now,
            });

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
                  cachedInputPerMtok:
                    payload.model.cachedInputPerMtok != null
                      ? String(payload.model.cachedInputPerMtok)
                      : null,
                  reason: "webhook_price_jump_guardrail",
                  sourceUrl: safeUrl.toString(),
                  sourcePublisher: safePublisher,
                  fetchedAt: now.toISOString(),
                },
                sourceId,
                confidence: "0.750",
                state: "pending",
              });
              action = "staged_price";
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
      revalidateTag(MODELS_PUBLIC_TAG, "max");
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
