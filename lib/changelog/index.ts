import { and, desc, eq, isNull } from "drizzle-orm";
import { createDbClient, type DbClient } from "@/lib/db";
import { changelog, companies, models, prices } from "@/lib/db/schema";
import { MODELS } from "@/lib/data/models";
import { computeBlendedPrice, formatPrice } from "@/lib/pricing";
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
  priceChangePct?: number | null;
  deprecationDate?: string | null;
}

export function computePriceChangePct(
  prevInput: number | null,
  prevOutput: number | null,
  nextInput: number | null,
  nextOutput: number | null,
): number | null {
  const prev = computeBlendedPrice(prevInput, prevOutput);
  const next = computeBlendedPrice(nextInput, nextOutput);
  if (prev === null || next === null || prev <= 0) return null;
  const pct = Math.round(((next - prev) / prev) * 100);
  return pct === 0 ? null : pct;
}

export function parsePriceChangePctFromSummary(summary: string): number | null {
  const match = summary.match(
    /\$(\d+(?:\.\d+)?)\s*\/\s*\$(\d+(?:\.\d+)?)\s*(?:→|->)\s*\$(\d+(?:\.\d+)?)\s*\/\s*\$(\d+(?:\.\d+)?)/,
  );
  if (!match) return null;
  return computePriceChangePct(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  );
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
  const priceChangePct = computePriceChangePct(
    input.prevInput,
    input.prevOutput,
    input.nextInput,
    input.nextOutput,
  );

  return {
    id: `price-${input.modelSlug}-${input.happenedAt}`,
    modelSlug: input.modelSlug,
    modelName: input.modelName,
    companyName: input.companyName,
    kind: "price",
    summary: `${input.companyName} ${input.modelName} price updated: ${prevText} → ${nextText} per 1M tokens.`,
    happenedAt: input.happenedAt,
    priceChangePct,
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
  const entries: ChangelogItem[] = MODELS.map((m) => ({
    id: `release-${m.slug}`,
    modelSlug: m.slug,
    modelName: m.name,
    companyName: m.companyName,
    kind: m.status && /deprecat|sunset/i.test(m.status) ? "deprecation" : "release",
    summary:
      m.status && /deprecat|sunset/i.test(m.status)
        ? `${m.companyName} ${m.name} marked ${m.status}.`
        : `${m.companyName} released ${m.name} (${m.tier}).`,
    happenedAt: m.releasedAt,
    deprecationDate: m.status?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null,
  }));

  return entries.sort((a, b) => b.happenedAt.localeCompare(a.happenedAt));
}

export async function getChangelogItems(): Promise<ChangelogItem[]> {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes("replace-with")) {
    return getStaticChangelogItems();
  }

  const { db, client } = createDbClient();
  try {
    const [dbLogs, dbModels] = await Promise.all([
      db
        .select({
          id: changelog.id,
          kind: changelog.kind,
          summary: changelog.summary,
          happenedAt: changelog.happenedAt,
          modelSlug: models.slug,
          modelName: models.name,
          modelStatus: models.status,
          companyName: companies.name,
        })
        .from(changelog)
        .innerJoin(models, eq(changelog.modelId, models.id))
        .innerJoin(companies, eq(models.companyId, companies.id))
        .orderBy(desc(changelog.happenedAt))
        .limit(120),
      db
        .select({
          slug: models.slug,
          name: models.name,
          status: models.status,
          releasedAt: models.releasedAt,
          companyName: companies.name,
        })
        .from(models)
        .innerJoin(companies, eq(models.companyId, companies.id)),
    ]);

    const items: ChangelogItem[] = dbLogs.map((r) => {
      const dateMatch =
        r.summary.match(/\d{4}-\d{2}-\d{2}/)?.[0] ??
        r.modelStatus?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ??
        null;
      const pctMatch = r.summary.match(/\(([+-]?\d+)%\)/)?.[1];
      const priceChangePct =
        pctMatch !== undefined ? Number(pctMatch) : parsePriceChangePctFromSummary(r.summary);
      return {
        id: `db-${r.id}`,
        modelSlug: r.modelSlug,
        modelName: r.modelName,
        companyName: r.companyName,
        kind: r.kind,
        summary: r.summary,
        happenedAt: r.happenedAt.toISOString().slice(0, 10),
        priceChangePct,
        deprecationDate: r.kind === "deprecation" ? dateMatch : null,
      };
    });

    // Surface any model status marked deprecated/sunset if not already logged
    const loggedSlugs = new Set(
      items.filter((i) => i.kind === "deprecation").map((i) => i.modelSlug),
    );
    for (const m of dbModels) {
      if (m.status && /deprecat|sunset/i.test(m.status) && !loggedSlugs.has(m.slug)) {
        const depDate = m.status.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
        items.push({
          id: `status-dep-${m.slug}`,
          modelSlug: m.slug,
          modelName: m.name,
          companyName: m.companyName,
          kind: "deprecation",
          summary: `${m.companyName} ${m.name} status: ${m.status}.`,
          happenedAt:
            depDate ?? (m.releasedAt ? m.releasedAt.toISOString().slice(0, 10) : "2026-01-01"),
          deprecationDate: depDate,
        });
      }
    }

    if (items.length === 0) {
      return getStaticChangelogItems();
    }
    return items.sort((a, b) => b.happenedAt.localeCompare(a.happenedAt));
  } catch {
    return getStaticChangelogItems();
  } finally {
    await client.end();
  }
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
    .map((item) => {
      const badge =
        item.priceChangePct !== undefined &&
        item.priceChangePct !== null &&
        item.priceChangePct !== 0
          ? ` [${item.priceChangePct > 0 ? `+${item.priceChangePct}%` : `${item.priceChangePct}%`}]`
          : item.kind === "deprecation"
            ? item.deprecationDate
              ? ` [Deprecating ${item.deprecationDate}]`
              : " [Deprecated]"
            : "";
      return `    <item>
      <title>${escapeXml(`${item.companyName} ${item.modelName} — ${item.kind}${badge}`)}</title>
      <category>${escapeXml(item.kind)}</category>
      <link>${escapeXml(`${SITE_URL}/m/${item.modelSlug}`)}</link>
      <guid isPermaLink="false">${escapeXml(item.id)}</guid>
      <pubDate>${new Date(item.happenedAt).toUTCString()}</pubDate>
      <description>${escapeXml(item.summary)}</description>
    </item>`;
    })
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
