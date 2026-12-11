import { and, eq, isNull } from "drizzle-orm";
import type { DbClient } from "@/lib/db";
import { changelog, prices } from "@/lib/db/schema";
import { MODELS } from "@/lib/data/models";
import { formatPrice } from "@/lib/pricing";
import { SITE_URL } from "@/lib/seo";

export type ChangelogKind = "price" | "release" | "deprecation";

export interface ChangelogItem {
  id: string;
  modelSlug: string;
  modelName: string;
  companyName: string;
  kind: ChangelogKind;
  summary: string;
  happenedAt: string;
}

export interface PriceChangeInput {
  modelSlug: string;
  modelName: string;
  companyName: string;
  prevInput: number | null;
  prevOutput: number | null;
  nextInput: number | null;
  nextOutput: number | null;
  happenedAt: string;
}

export function createPriceChangeChangelogEntry(input: PriceChangeInput): ChangelogItem | null {
  if (input.prevInput === input.nextInput && input.prevOutput === input.nextOutput) {
    return null;
  }

  const prevText = `${formatPrice(input.prevInput)} / ${formatPrice(input.prevOutput)}`;
  const nextText = `${formatPrice(input.nextInput)} / ${formatPrice(input.nextOutput)}`;

  return {
    id: `price-${input.modelSlug}-${input.happenedAt}`,
    modelSlug: input.modelSlug,
    modelName: input.modelName,
    companyName: input.companyName,
    kind: "price",
    summary: `${input.companyName} ${input.modelName} price updated: ${prevText} → ${nextText} per 1M tokens.`,
    happenedAt: input.happenedAt,
  };
}

export async function applyPriceChangeWithChangelog(
  db: DbClient,
  params: {
    modelId: number;
    modelSlug: string;
    modelName: string;
    companyName: string;
    inputPerMtok: number | null;
    outputPerMtok: number | null;
    cachedInputPerMtok: number | null;
    sourceId: number;
    effectiveFrom: Date;
    notes?: string | null;
  },
) {
  const currentRows = await db
    .select({
      id: prices.id,
      inputPerMtok: prices.inputPerMtok,
      outputPerMtok: prices.outputPerMtok,
    })
    .from(prices)
    .where(and(eq(prices.modelId, params.modelId), isNull(prices.effectiveTo)))
    .limit(1);

  const current = currentRows[0];
  const prevInput = current?.inputPerMtok ? Number(current.inputPerMtok) : null;
  const prevOutput = current?.outputPerMtok ? Number(current.outputPerMtok) : null;

  if (current) {
    await db
      .update(prices)
      .set({ effectiveTo: params.effectiveFrom })
      .where(eq(prices.id, current.id));
  }

  await db.insert(prices).values({
    modelId: params.modelId,
    inputPerMtok: params.inputPerMtok === null ? null : params.inputPerMtok.toString(),
    outputPerMtok: params.outputPerMtok === null ? null : params.outputPerMtok.toString(),
    cachedInputPerMtok:
      params.cachedInputPerMtok === null ? null : params.cachedInputPerMtok.toString(),
    notes: params.notes ?? null,
    effectiveFrom: params.effectiveFrom,
    effectiveTo: null,
    sourceId: params.sourceId,
  });

  const entry = createPriceChangeChangelogEntry({
    modelSlug: params.modelSlug,
    modelName: params.modelName,
    companyName: params.companyName,
    prevInput,
    prevOutput,
    nextInput: params.inputPerMtok,
    nextOutput: params.outputPerMtok,
    happenedAt: params.effectiveFrom.toISOString(),
  });

  if (entry) {
    await db.insert(changelog).values({
      modelId: params.modelId,
      kind: "price",
      summary: entry.summary,
      happenedAt: params.effectiveFrom,
    });
  }

  return entry;
}

export function getStaticChangelogItems(): ChangelogItem[] {
  const releaseEntries: ChangelogItem[] = MODELS.map((m) => ({
    id: `release-${m.slug}`,
    modelSlug: m.slug,
    modelName: m.name,
    companyName: m.companyName,
    kind: "release",
    summary: `${m.companyName} released ${m.name} (${m.tier}).`,
    happenedAt: m.releasedAt,
  }));

  return releaseEntries.sort((a, b) => b.happenedAt.localeCompare(a.happenedAt));
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildRssXml(items: ChangelogItem[]): string {
  const itemXml = items
    .map(
      (item) => `    <item>
      <title>${escapeXml(`${item.companyName} ${item.modelName} — ${item.kind}`)}</title>
      <link>${escapeXml(`${SITE_URL}/m/${item.modelSlug}`)}</link>
      <guid isPermaLink="false">${escapeXml(item.id)}</guid>
      <pubDate>${new Date(item.happenedAt).toUTCString()}</pubDate>
      <description>${escapeXml(item.summary)}</description>
    </item>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>checkModels Changelog</title>
    <link>${escapeXml(`${SITE_URL}/changelog`)}</link>
    <description>AI model launches, price updates, and deprecations tracked by checkModels.</description>
${itemXml}
  </channel>
</rss>`;
}
