import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createDbClient, type DbClient } from "@/lib/db";
import { changelog, companies, models, prices } from "@/lib/db/schema";
import { MODELS } from "@/lib/data/models";
import { logError } from "@/lib/logging";
import { computeBlendedPrice, formatPrice } from "@/lib/pricing";
import { SITE_URL } from "@/lib/seo";

export type ChangelogKind = "price" | "release" | "deprecation";

export const OLD_MODEL_RELEASE_THRESHOLD_DAYS = 30;
export const EXTREME_PRICE_SWING_THRESHOLD_PCT = 200;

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
  unverified?: boolean;
}

export interface ParsedPriceDelta {
  prevInput: number;
  prevOutput: number;
  nextInput: number;
  nextOutput: number;
}

export function isPlausibleDeprecationDate(
  sunsetDateIso: string | null | undefined,
  releaseDateIso?: string | null,
): boolean {
  if (!sunsetDateIso) return false;
  const sunsetMs = parseStrictIsoDateMs(sunsetDateIso);
  if (sunsetMs === null) return false;
  // Reject absurd pre-LLM or far-future dates
  const minMs = Date.UTC(2020, 0, 1);
  const maxMs = Date.UTC(new Date().getUTCFullYear() + 20, 11, 31);
  if (sunsetMs < minMs || sunsetMs > maxMs) return false;
  if (releaseDateIso) {
    const releaseMs = parseStrictIsoDateMs(releaseDateIso);
    if (releaseMs !== null && sunsetMs <= releaseMs) {
      return false;
    }
  }
  return true;
}

export function extractDeprecationDateFromSummary(
  summary: string,
  modelStatus?: string | null,
  releasedAt?: string | null,
): string | null {
  // Prefer explicit sunset phrasing (e.g. "... scheduled deprecation for GPT-4o (2024-05-13) on 2027-01-13")
  const explicitMatch = summary.match(
    /\b(?:on|by|effective|after|scheduled\s+(?:for|on))\s+(\d{4}-\d{2}-\d{2})\b/i,
  )?.[1];
  if (explicitMatch && isPlausibleDeprecationDate(explicitMatch, releasedAt)) {
    return explicitMatch;
  }
  const allDates = [
    ...summary.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g),
    ...(modelStatus ? [...modelStatus.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)] : []),
  ].map((m) => m[1]!);
  for (const candidate of allDates) {
    if (isPlausibleDeprecationDate(candidate, releasedAt)) {
      return candidate;
    }
  }
  return null;
}

export function formatReleaseChangelogSummary(
  modelName: string,
  releasedAt: string | Date | null | undefined,
  ingestedAt: Date,
  sourceLabel: string,
): string {
  const releaseIso =
    releasedAt instanceof Date
      ? releasedAt.toISOString().slice(0, 10)
      : typeof releasedAt === "string"
        ? releasedAt.trim().slice(0, 10)
        : "";
  const releaseMs = releaseIso ? parseStrictIsoDateMs(releaseIso) : null;
  const ageDays = releaseMs !== null ? (ingestedAt.getTime() - releaseMs) / 86_400_000 : null;
  if (releaseMs === null || ageDays === null || ageDays > OLD_MODEL_RELEASE_THRESHOLD_DAYS) {
    const releaseNote =
      releaseMs !== null ? ` (released ${releaseIso}, ${sourceLabel})` : ` (${sourceLabel})`;
    return `Added to directory: ${modelName}${releaseNote}`;
  }
  return `New model: ${modelName} (${sourceLabel})`;
}

export function parsePriceDeltaFromSummary(summary: string): ParsedPriceDelta | null {
  const match = summary.match(
    /\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*\/\s*\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:→|->)\s*\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*\/\s*\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/,
  );
  if (!match) return null;
  const toNum = (s: string) => Number(s.replaceAll(",", ""));
  const prevInput = toNum(match[1]!);
  const prevOutput = toNum(match[2]!);
  const nextInput = toNum(match[3]!);
  const nextOutput = toNum(match[4]!);
  if (
    !Number.isFinite(prevInput) ||
    !Number.isFinite(prevOutput) ||
    !Number.isFinite(nextInput) ||
    !Number.isFinite(nextOutput)
  ) {
    return null;
  }
  return { prevInput, prevOutput, nextInput, nextOutput };
}

export function isNoOpPriceSummary(summary: string): boolean {
  const parsed = parsePriceDeltaFromSummary(summary);
  if (!parsed) return false;
  return parsed.prevInput === parsed.nextInput && parsed.prevOutput === parsed.nextOutput;
}

export function isExtremePriceSwingPct(
  pct: number | null | undefined,
  thresholdPct = EXTREME_PRICE_SWING_THRESHOLD_PCT,
): boolean {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return false;
  return Math.abs(pct) > thresholdPct;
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
  const parsed = parsePriceDeltaFromSummary(summary);
  if (!parsed) return null;
  return computePriceChangePct(
    parsed.prevInput,
    parsed.prevOutput,
    parsed.nextInput,
    parsed.nextOutput,
  );
}

/**
 * Cleans changelog items before rendering/publishing:
 * 1. Drops no-op price entries (old == new).
 * 2. Collapses same-model, same-day price changes to a single net entry (first old -> last new);
 *    drops the group completely if net change is zero (eliminating flip-flop pairs).
 * 3. Flags extreme net price swings (>200% blended) as unverified.
 * 4. Relabels old models ingested >30 days after release as "Added to directory".
 * 5. Validates deprecation dates against model release dates (no sunset <= release).
 */
export function sanitizeChangelogItems(
  items: readonly ChangelogItem[],
  releaseDateBySlug?: ReadonlyMap<string, string | null>,
): ChangelogItem[] {
  const passthrough: ChangelogItem[] = [];
  const priceGroups = new Map<string, ChangelogItem[]>();

  for (const rawItem of items) {
    const releasedAt = releaseDateBySlug?.get(rawItem.modelSlug) ?? null;

    if (rawItem.kind === "price") {
      if (isNoOpPriceSummary(rawItem.summary)) {
        continue;
      }
      const dayKey = `${rawItem.modelSlug}::${rawItem.happenedAt.slice(0, 10)}`;
      const list = priceGroups.get(dayKey) ?? [];
      list.push(rawItem);
      priceGroups.set(dayKey, list);
      continue;
    }

    if (rawItem.kind === "release") {
      const releaseMs = releasedAt ? parseStrictIsoDateMs(releasedAt) : null;
      const happenedMs = parseStrictIsoDateMs(rawItem.happenedAt);
      const isOldRelease =
        releaseMs !== null &&
        happenedMs !== null &&
        (happenedMs - releaseMs) / 86_400_000 > OLD_MODEL_RELEASE_THRESHOLD_DAYS;
      if (
        isOldRelease &&
        /auto-published new model|^new model:|^approved\b/i.test(rawItem.summary)
      ) {
        const sourceMatch = rawItem.summary.match(/\(([^()]+)\)\s*$/);
        const source =
          sourceMatch && sourceMatch[1] && !/^\d{4}-\d{2}-\d{2}$/.test(sourceMatch[1])
            ? sourceMatch[1]
            : null;
        const metaParts = [`released ${releasedAt}`];
        if (source) metaParts.push(source);
        passthrough.push({
          ...rawItem,
          summary: `Added to directory: ${rawItem.modelName} (${metaParts.join(", ")})`,
        });
        continue;
      }
      passthrough.push(rawItem);
      continue;
    }

    if (rawItem.kind === "deprecation") {
      const depDate = extractDeprecationDateFromSummary(rawItem.summary, null, releasedAt);
      if (
        rawItem.deprecationDate &&
        !isPlausibleDeprecationDate(rawItem.deprecationDate, releasedAt)
      ) {
        passthrough.push({ ...rawItem, deprecationDate: depDate });
        continue;
      }
      passthrough.push({
        ...rawItem,
        deprecationDate: depDate ?? rawItem.deprecationDate ?? null,
      });
      continue;
    }

    passthrough.push(rawItem);
  }

  for (const group of priceGroups.values()) {
    if (group.length === 1) {
      const only = group[0]!;
      const parsed = parsePriceDeltaFromSummary(only.summary);
      const pct = parsed
        ? computePriceChangePct(
            parsed.prevInput,
            parsed.prevOutput,
            parsed.nextInput,
            parsed.nextOutput,
          )
        : (only.priceChangePct ?? null);
      const sourceMatch = only.summary.match(/\(([^()]+)\)\s*$/);
      const sourceSuffix =
        sourceMatch?.[1] && !/^\d{4}-\d{2}-\d{2}$/.test(sourceMatch[1])
          ? ` (${sourceMatch[1]})`
          : "";
      const formattedSummary = parsed
        ? `Updated pricing for ${only.modelName}: ${formatPrice(parsed.prevInput)} / ${formatPrice(parsed.prevOutput)} → ${formatPrice(parsed.nextInput)} / ${formatPrice(parsed.nextOutput)}${sourceSuffix}`
        : only.summary;
      passthrough.push({
        ...only,
        summary: formattedSummary,
        priceChangePct: pct,
        unverified: isExtremePriceSwingPct(pct) ? true : only.unverified,
      });
      continue;
    }

    // Multiple same-model, same-day price changes -> sort oldest-to-newest by numeric db id or timestamp
    const ordered = [...group].sort((a, b) => {
      const timeCmp = a.happenedAt.localeCompare(b.happenedAt);
      if (timeCmp !== 0) return timeCmp;
      const aId = Number(a.id.replace(/^db-/, ""));
      const bId = Number(b.id.replace(/^db-/, ""));
      if (Number.isFinite(aId) && Number.isFinite(bId)) return aId - bId;
      return a.id.localeCompare(b.id);
    });
    const first = ordered[0]!;
    const last = ordered[ordered.length - 1]!;
    const firstDelta = parsePriceDeltaFromSummary(first.summary);
    const lastDelta = parsePriceDeltaFromSummary(last.summary);
    if (!firstDelta || !lastDelta) {
      passthrough.push(last);
      continue;
    }
    if (
      firstDelta.prevInput === lastDelta.nextInput &&
      firstDelta.prevOutput === lastDelta.nextOutput
    ) {
      // Net change over the day is zero (flip-flop cancelled out) -> suppress completely.
      continue;
    }
    const netPct = computePriceChangePct(
      firstDelta.prevInput,
      firstDelta.prevOutput,
      lastDelta.nextInput,
      lastDelta.nextOutput,
    );
    const sourceMatch = last.summary.match(/\(([^()]+)\)\s*$/);
    const sourceSuffix = sourceMatch?.[1] ? ` (${sourceMatch[1]})` : "";
    passthrough.push({
      ...last,
      summary: `Updated pricing for ${last.modelName}: ${formatPrice(firstDelta.prevInput)} / ${formatPrice(firstDelta.prevOutput)} → ${formatPrice(lastDelta.nextInput)} / ${formatPrice(lastDelta.nextOutput)}${sourceSuffix} (net of ${ordered.length} updates)`,
      priceChangePct: netPct,
      unverified: isExtremePriceSwingPct(netPct) ? true : last.unverified,
    });
  }

  return passthrough.sort((a, b) => {
    const cmp = b.happenedAt.localeCompare(a.happenedAt);
    if (cmp !== 0) return cmp;
    const aId = Number(a.id.replace(/^db-/, ""));
    const bId = Number(b.id.replace(/^db-/, ""));
    if (Number.isFinite(aId) && Number.isFinite(bId)) return bId - aId;
    return b.id.localeCompare(a.id);
  });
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
  const prevInput =
    current?.inputPerMtok !== null && current?.inputPerMtok !== undefined
      ? Number(current.inputPerMtok)
      : null;
  const prevOutput =
    current?.outputPerMtok !== null && current?.outputPerMtok !== undefined
      ? Number(current.outputPerMtok)
      : null;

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
    deprecationDate:
      m.status && /deprecat|sunset/i.test(m.status)
        ? extractDeprecationDateFromSummary(m.status, m.status, m.releasedAt)
        : null,
  }));

  return entries.sort((a, b) => b.happenedAt.localeCompare(a.happenedAt));
}

export interface ChangelogDataResult {
  items: ChangelogItem[];
  source: "live" | "fallback";
}

export function resolveChangelogKindFilter(raw?: string | null): ChangelogKind | "all" {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === "price" || normalized === "release" || normalized === "deprecation") {
    return normalized;
  }
  return "all";
}

let lastGoodChangelog: ChangelogDataResult | null = null;

async function fetchChangelogDataFromDb(): Promise<ChangelogDataResult> {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes("replace-with")) {
    return { items: getStaticChangelogItems(), source: "fallback" };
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
          modelReleasedAt: models.releasedAt,
          companyName: companies.name,
        })
        .from(changelog)
        .innerJoin(models, eq(changelog.modelId, models.id))
        .innerJoin(companies, eq(models.companyId, companies.id))
        .orderBy(desc(changelog.happenedAt), desc(changelog.id))
        .limit(300),
      db
        .select({
          slug: models.slug,
          name: models.name,
          status: models.status,
          releasedAt: models.releasedAt,
          companyName: companies.name,
        })
        .from(models)
        .innerJoin(companies, eq(models.companyId, companies.id))
        .where(or(ilike(models.status, "%deprecat%"), ilike(models.status, "%sunset%"))),
    ]);

    const AA_CHANGELOG_RE = /artificial\s+analysis|\baa\s+(intelligence|coding|agentic)\s+index\b/i;
    const releaseDateBySlug = new Map<string, string | null>();
    for (const r of dbLogs) {
      if (!releaseDateBySlug.has(r.modelSlug)) {
        releaseDateBySlug.set(
          r.modelSlug,
          r.modelReleasedAt ? r.modelReleasedAt.toISOString().slice(0, 10) : null,
        );
      }
    }
    for (const m of dbModels) {
      if (!releaseDateBySlug.has(m.slug)) {
        releaseDateBySlug.set(
          m.slug,
          m.releasedAt ? m.releasedAt.toISOString().slice(0, 10) : null,
        );
      }
    }

    const items: ChangelogItem[] = dbLogs
      .filter((r) => !AA_CHANGELOG_RE.test(r.summary))
      .map((r) => {
        const releasedIso = r.modelReleasedAt ? r.modelReleasedAt.toISOString().slice(0, 10) : null;
        const depDate =
          r.kind === "deprecation"
            ? extractDeprecationDateFromSummary(r.summary, r.modelStatus, releasedIso)
            : null;
        const pctMatch = r.summary.match(/\(([+-]?\d+)%\)/)?.[1];
        const priceChangePct =
          r.kind === "price"
            ? pctMatch !== undefined
              ? Number(pctMatch)
              : parsePriceChangePctFromSummary(r.summary)
            : undefined;
        return {
          id: `db-${r.id}`,
          modelSlug: r.modelSlug,
          modelName: r.modelName,
          companyName: r.companyName,
          kind: r.kind,
          summary: r.summary,
          happenedAt: r.happenedAt.toISOString().slice(0, 10),
          priceChangePct,
          deprecationDate: depDate,
        };
      });

    // Surface any model status marked deprecated/sunset if not already logged
    const loggedSlugs = new Set(
      items.filter((i) => i.kind === "deprecation").map((i) => i.modelSlug),
    );
    for (const m of dbModels) {
      if (m.status && /deprecat|sunset/i.test(m.status) && !loggedSlugs.has(m.slug)) {
        const releasedIso = m.releasedAt ? m.releasedAt.toISOString().slice(0, 10) : null;
        const depDate = extractDeprecationDateFromSummary(m.status, m.status, releasedIso);
        items.push({
          id: `status-dep-${m.slug}`,
          modelSlug: m.slug,
          modelName: m.name,
          companyName: m.companyName,
          kind: "deprecation",
          summary: `${m.companyName} ${m.name} status: ${m.status}.`,
          happenedAt: depDate ?? releasedIso ?? "",
          deprecationDate: depDate,
        });
      }
    }

    const cleaned = sanitizeChangelogItems(items, releaseDateBySlug).slice(0, 120);
    if (cleaned.length === 0) {
      return { items: getStaticChangelogItems(), source: "fallback" };
    }
    return {
      items: cleaned,
      source: "live",
    };
  } catch (err) {
    logError("changelog_fetch_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw err;
  } finally {
    await client.end();
  }
}

export async function getChangelogData(): Promise<ChangelogDataResult> {
  try {
    const cached = unstable_cache(fetchChangelogDataFromDb, ["public-changelog-v2"], {
      tags: [MODELS_PUBLIC_TAG],
      revalidate: 3600,
    });
    const result = await cached();
    if (result.source === "live") {
      lastGoodChangelog = result;
    }
    return result;
  } catch (err) {
    if (err instanceof Error && err.message.includes("incrementalCache missing")) {
      try {
        const result = await fetchChangelogDataFromDb();
        if (result.source === "live") {
          lastGoodChangelog = result;
        }
        return result;
      } catch {
        return lastGoodChangelog ?? { items: getStaticChangelogItems(), source: "fallback" };
      }
    }
    logError("changelog_cache_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return lastGoodChangelog ?? { items: getStaticChangelogItems(), source: "fallback" };
  }
}

export async function getChangelogItems(): Promise<ChangelogItem[]> {
  const { items } = await getChangelogData();
  return items;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function parseStrictIsoDateMs(raw: string): number | null {
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const ms = Date.UTC(year, month - 1, day);
    const d = new Date(ms);
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
      return null;
    }
    return ms;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function buildRssXml(items: ChangelogItem[]): string {
  let latestMs: number | null = null;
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
      const parsedMs = parseStrictIsoDateMs(item.happenedAt);
      if (parsedMs !== null && (latestMs === null || parsedMs > latestMs)) {
        latestMs = parsedMs;
      }
      const pubDateLine =
        parsedMs !== null ? `\n      <pubDate>${new Date(parsedMs).toUTCString()}</pubDate>` : "";
      return `    <item>
      <title>${escapeXml(`${item.companyName} ${item.modelName} — ${item.kind}${badge}`)}</title>
      <category>${escapeXml(item.kind)}</category>
      <link>${escapeXml(`${SITE_URL}/m/${encodeURIComponent(item.modelSlug)}`)}</link>
      <guid isPermaLink="false">${escapeXml(item.id)}</guid>${pubDateLine}
      <description>${escapeXml(item.summary)}</description>
    </item>`;
    })
    .join("\n");

  const lastBuildDateLine =
    latestMs !== null
      ? `\n    <lastBuildDate>${new Date(latestMs).toUTCString()}</lastBuildDate>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>checkModels Changelog</title>
    <link>${escapeXml(`${SITE_URL}/changelog`)}</link>
    <atom:link href="${escapeXml(`${SITE_URL}/rss.xml`)}" rel="self" type="application/rss+xml" />
    <description>AI model launches, price updates, and deprecations tracked by checkModels.</description>
    <language>en</language>${lastBuildDateLine}
${itemXml}
  </channel>
</rss>`;
}
