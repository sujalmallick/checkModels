import type { ModelItem } from "@/lib/data/types";
import { computeModelCompleteness } from "@/lib/model-display";
import { computeBlendedPrice, hasPublishedTokenPrice } from "@/lib/pricing";

export type ListSortMode = "default" | "cheapest" | "fastest" | "context" | "newest";

export interface PublicExportModel {
  slug: string;
  name: string;
  companySlug: string;
  companyName: string;
  apiId: string | null;
  contextTokens: number | null;
  maxOutputTokens: number | null;
  inputPerMtok: number | null;
  outputPerMtok: number | null;
  blendedPerMtok: number | null;
  openWeights: boolean;
  license: string | null;
  releasedAt: string;
  status: string;
  bestFor: string;
}

const CSV_HEADERS: ReadonlyArray<keyof PublicExportModel> = [
  "slug",
  "name",
  "companySlug",
  "companyName",
  "apiId",
  "contextTokens",
  "maxOutputTokens",
  "inputPerMtok",
  "outputPerMtok",
  "blendedPerMtok",
  "openWeights",
  "license",
  "releasedAt",
  "status",
  "bestFor",
];

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  direction: "asc" | "desc",
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === "asc" ? a - b : b - a;
}

function parseReleasedTimestamp(releasedAt: string | null | undefined): number | null {
  if (!releasedAt) return null;
  const trimmed = releasedAt.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-") return null;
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
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Sorts model items for the list view without mutating the input array.
 * Default order places models with published pricing AND context window first,
 * ranked by data completeness, then newest valid release date, then name.
 * Missing, unpriced, unscored, or invalid values are always placed last.
 */
export function sortListModels(models: ModelItem[], sortMode: ListSortMode): ModelItem[] {
  if (sortMode === "default") {
    return [...models].sort((a, b) => {
      const aCore =
        hasPublishedTokenPrice(a.inputPerMtok, a.outputPerMtok) &&
        typeof a.contextTokens === "number" &&
        Number.isFinite(a.contextTokens) &&
        a.contextTokens > 0;
      const bCore =
        hasPublishedTokenPrice(b.inputPerMtok, b.outputPerMtok) &&
        typeof b.contextTokens === "number" &&
        Number.isFinite(b.contextTokens) &&
        b.contextTokens > 0;
      if (aCore !== bCore) return aCore ? -1 : 1;

      const compDiff = computeModelCompleteness(b) - computeModelCompleteness(a);
      if (compDiff !== 0) return compDiff;

      const dateDiff = compareNullableNumbers(
        parseReleasedTimestamp(a.releasedAt),
        parseReleasedTimestamp(b.releasedAt),
        "desc",
      );
      if (dateDiff !== 0) return dateDiff;

      return a.name.localeCompare(b.name);
    });
  }

  return [...models].sort((a, b) => {
    switch (sortMode) {
      case "cheapest": {
        const aBlended = computeBlendedPrice(a.inputPerMtok, a.outputPerMtok);
        const bBlended = computeBlendedPrice(b.inputPerMtok, b.outputPerMtok);
        return compareNullableNumbers(
          aBlended !== null && Number.isFinite(aBlended) ? aBlended : null,
          bBlended !== null && Number.isFinite(bBlended) ? bBlended : null,
          "asc",
        );
      }
      case "fastest": {
        const aSpeed =
          typeof a.speedTokensPerSec === "number" && Number.isFinite(a.speedTokensPerSec)
            ? a.speedTokensPerSec
            : null;
        const bSpeed =
          typeof b.speedTokensPerSec === "number" && Number.isFinite(b.speedTokensPerSec)
            ? b.speedTokensPerSec
            : null;
        return compareNullableNumbers(aSpeed, bSpeed, "desc");
      }
      case "context": {
        const aCtx =
          typeof a.contextTokens === "number" && Number.isFinite(a.contextTokens)
            ? a.contextTokens
            : null;
        const bCtx =
          typeof b.contextTokens === "number" && Number.isFinite(b.contextTokens)
            ? b.contextTokens
            : null;
        return compareNullableNumbers(aCtx, bCtx, "desc");
      }
      case "newest": {
        return compareNullableNumbers(
          parseReleasedTimestamp(a.releasedAt),
          parseReleasedTimestamp(b.releasedAt),
          "desc",
        );
      }
    }
  });
}

/**
 * Neutralizes spreadsheet formula injection and applies RFC 4180 CSV quoting.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  const raw = String(value);
  const needsFormulaNeutralization =
    FORMULA_INJECTION_RE.test(raw) || FORMULA_INJECTION_RE.test(raw.trimStart());
  const safe = needsFormulaNeutralization ? `'${raw}` : raw;

  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function toPublicExportModel(model: ModelItem): PublicExportModel {
  return {
    slug: model.slug,
    name: model.name,
    companySlug: model.companySlug,
    companyName: model.companyName,
    apiId: model.apiId,
    contextTokens: model.contextTokens,
    maxOutputTokens: model.maxOutputTokens,
    inputPerMtok: model.inputPerMtok,
    outputPerMtok: model.outputPerMtok,
    blendedPerMtok: computeBlendedPrice(model.inputPerMtok, model.outputPerMtok),
    openWeights: model.openWeights,
    license: model.license,
    releasedAt: model.releasedAt,
    status: model.status ?? "active",
    bestFor: model.bestFor,
  };
}

/**
 * Builds an RFC 4180 CSV export using public-only fields (no AA-derived metrics).
 */
export function buildModelsCsv(models: ModelItem[]): string {
  const headerLine = CSV_HEADERS.map((h) => escapeCsvCell(h)).join(",");
  const rows = models.map((model) => {
    const record = toPublicExportModel(model);
    return CSV_HEADERS.map((key) => escapeCsvCell(record[key])).join(",");
  });
  return [headerLine, ...rows].join("\r\n");
}

/**
 * Builds a formatted JSON export string matching the public API field boundary.
 */
export function buildPublicModelsExportJson(models: ModelItem[]): string {
  const exported = models.map(toPublicExportModel);
  return JSON.stringify(
    {
      version: "v1",
      count: exported.length,
      models: exported,
    },
    null,
    2,
  );
}
