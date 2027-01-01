import type { ModelItem } from "@/lib/data/types";
import { expandBenchmarkScores, type ExpandedBenchmarkItem } from "@/lib/benchmarks/format";
import { formatUsd } from "@/lib/calculator";
import {
  computeBlendedPrice,
  formatPrice,
  formatTokenPricePair,
  formatTokens,
  hasPublishedTokenPrice,
} from "@/lib/pricing";
import { formatAccessLabel, getSafeExternalUrl, resolveBestFor } from "@/lib/model-display";

export const MAX_COMPARE_MODELS = 4;

export interface AlignedBenchmarkRow {
  key: string;
  label: string;
  kind: "independent" | "lab";
  values: Array<ExpandedBenchmarkItem | null>;
  winnerIndexes: number[];
}

/**
 * Returns the indexes holding the best value when at least two valid values differ.
 */
export function findWinnerIndexes(
  values: ReadonlyArray<number | null | undefined>,
  direction: "min" | "max",
): number[] {
  const valid = values
    .map((v, idx) => ({ v, idx }))
    .filter((entry): entry is { v: number; idx: number } => {
      return typeof entry.v === "number" && Number.isFinite(entry.v);
    });

  if (valid.length < 2) return [];

  const nums = valid.map((e) => e.v);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (min === max) return [];

  const best = direction === "min" ? min : max;
  return valid.filter((e) => e.v === best).map((e) => e.idx);
}

/**
 * Produces short, plain-English deltas comparing a model against the baseline model.
 */
export function summarizeModelDelta(baseline: ModelItem, candidate: ModelItem): string[] {
  const notes: string[] = [];

  const baseBlended = computeBlendedPrice(baseline.inputPerMtok, baseline.outputPerMtok);
  const candBlended = computeBlendedPrice(candidate.inputPerMtok, candidate.outputPerMtok);
  if (baseBlended !== null && candBlended !== null && baseBlended > 0 && candBlended > 0) {
    const ratio = candBlended / baseBlended;
    if (ratio <= 0.9) {
      notes.push(`${Math.round((1 - ratio) * 100)}% cheaper`);
    } else if (ratio >= 1.15) {
      notes.push(
        ratio >= 2 ? `${ratio.toFixed(1)}× pricier` : `${Math.round((ratio - 1) * 100)}% pricier`,
      );
    }
  } else if (baseBlended !== null && baseBlended > 0 && candBlended === 0) {
    notes.push("Free");
  } else if (baseBlended === 0 && candBlended !== null && candBlended > 0) {
    notes.push(`Paid (${formatPrice(candBlended)}/1M)`);
  }

  const baseSpeed = baseline.speedTokensPerSec;
  const candSpeed = candidate.speedTokensPerSec;
  if (
    typeof baseSpeed === "number" &&
    typeof candSpeed === "number" &&
    Number.isFinite(baseSpeed) &&
    Number.isFinite(candSpeed) &&
    baseSpeed > 0 &&
    candSpeed > 0
  ) {
    const speedRatio = candSpeed / baseSpeed;
    if (speedRatio >= 1.2) {
      notes.push(`${speedRatio.toFixed(1).replace(/\.0$/, "")}× faster`);
    } else if (speedRatio <= 0.8) {
      notes.push(`${(1 / speedRatio).toFixed(1).replace(/\.0$/, "")}× slower`);
    }
  }

  const baseIi = baseline.intelligenceIndex;
  const candIi = candidate.intelligenceIndex;
  if (
    typeof baseIi === "number" &&
    typeof candIi === "number" &&
    Number.isFinite(baseIi) &&
    Number.isFinite(candIi)
  ) {
    const diff = Math.round((candIi - baseIi) * 10) / 10;
    if (Math.abs(diff) >= 1) {
      notes.push(`${diff > 0 ? "+" : ""}${diff} pts`);
    }
  }

  return notes;
}

function getDedupedExpandedBenchmarks(model: ModelItem): ExpandedBenchmarkItem[] {
  const expanded = expandBenchmarkScores(model.scores);
  const hasParsedAa = expanded.some(
    (b) =>
      b.benchmarkSlug === "seed-reported-notes" &&
      /^artificial analysis(?:\s+intelligence)?\s+index$/i.test(b.name),
  );
  return expanded.filter((b) => !(hasParsedAa && b.benchmarkSlug === "aa-intelligence-index"));
}

/**
 * Aligns benchmarks by normalized name across compared models so rows line up side by side.
 */
export function alignBenchmarks(models: readonly ModelItem[]): AlignedBenchmarkRow[] {
  const rowMap = new Map<
    string,
    { label: string; kind: "independent" | "lab"; values: Array<ExpandedBenchmarkItem | null> }
  >();

  models.forEach((model, modelIdx) => {
    const items = getDedupedExpandedBenchmarks(model);
    for (const item of items) {
      const cleanName = item.name.trim();
      const normalizedKey = cleanName.toLowerCase().replace(/\s+/g, " ");
      if (!normalizedKey) continue;
      if (normalizedKey === "lab-reported" && item.scoreLabel.trim().toLowerCase() === "note") {
        continue;
      }

      let row = rowMap.get(normalizedKey);
      if (!row) {
        row = {
          label: cleanName,
          kind: item.kind,
          values: Array.from({ length: models.length }, () => null),
        };
        rowMap.set(normalizedKey, row);
      }
      const existing = row.values[modelIdx];
      if (!existing || (item.measuredAt && item.measuredAt > (existing.measuredAt ?? ""))) {
        row.values[modelIdx] = item;
      }
    }
  });

  const LOWER_IS_BETTER_RE =
    /\b(?:ttft|latency|time[\s-]to[\s-]first[\s-]token|error[\s-]rate|cost[\s-]per)\b/i;
  const rows: AlignedBenchmarkRow[] = [];
  for (const [key, entry] of rowMap.entries()) {
    const numericVals = entry.values.map((v) => (v ? v.numericValue : null));
    const direction = LOWER_IS_BETTER_RE.test(`${key} ${entry.label}`) ? "min" : "max";
    rows.push({
      key,
      label: entry.label,
      kind: entry.kind,
      values: entry.values,
      winnerIndexes: findWinnerIndexes(numericVals, direction),
    });
  }

  // Show benchmarks shared by more models first, then alphabetical
  return rows.sort((a, b) => {
    const aCount = a.values.filter(Boolean).length;
    const bCount = b.values.filter(Boolean).length;
    if (aCount !== bCount) return bCount - aCount;
    return a.label.localeCompare(b.label);
  });
}

function escapeMdCell(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

function escapeMdCode(value: string): string {
  const sanitized = value
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .trim();
  const matches = sanitized.match(/`+/g);
  const longest = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = "`".repeat(longest + 1);
  return `${fence}${sanitized}${fence}`;
}

export interface FormatCompareMarkdownOptions {
  /** Optional 30-day monthly cost estimate per model (aligned by index with `models`). */
  monthlyEstimates?: Array<number | null>;
}

/**
 * Formats selected models as a clean Markdown table ready to paste into PRs, docs, or Slack.
 */
export function formatCompareMarkdown(
  models: readonly ModelItem[],
  options?: FormatCompareMarkdownOptions,
): string {
  if (models.length === 0) return "";

  const header = `| Metric | ${models.map((m) => escapeMdCell(m.name)).join(" | ")} |`;
  const sep = `| --- | ${models.map(() => "---").join(" | ")} |`;

  const row = (label: string, vals: string[]) =>
    `| ${escapeMdCell(label)} | ${vals.map(escapeMdCell).join(" | ")} |`;
  const rawRow = (label: string, vals: string[]) =>
    `| ${escapeMdCell(label)} | ${vals.join(" | ")} |`;

  const lines: string[] = [
    header,
    sep,
    row(
      "Company",
      models.map((m) => m.companyName),
    ),
    rawRow(
      "API ID",
      models.map((m) => (m.apiId ? escapeMdCode(m.apiId) : "—")),
    ),
    row(
      "Input / Output (1M)",
      models.map((m) => formatTokenPricePair(m.inputPerMtok, m.outputPerMtok)),
    ),
    row(
      "Cached input (1M)",
      models.map((m) =>
        hasPublishedTokenPrice(m.inputPerMtok, m.outputPerMtok)
          ? formatPrice(m.cachedInputPerMtok)
          : "—",
      ),
    ),
    row(
      "Blended (3:1)",
      models.map((m) => formatPrice(computeBlendedPrice(m.inputPerMtok, m.outputPerMtok))),
    ),
  ];

  if (options?.monthlyEstimates && options.monthlyEstimates.length === models.length) {
    lines.push(
      row(
        "Est. monthly cost (30d)",
        options.monthlyEstimates.map((val) => formatUsd(val)),
      ),
    );
  }

  lines.push(
    row(
      "Context",
      models.map((m) => formatTokens(m.contextTokens)),
    ),
    row(
      "Max output",
      models.map((m) => formatTokens(m.maxOutputTokens)),
    ),
    ...(models.some(
      (m) => typeof m.intelligenceIndex === "number" && Number.isFinite(m.intelligenceIndex),
    )
      ? [
          row(
            "Intelligence Index",
            models.map((m) =>
              typeof m.intelligenceIndex === "number" && Number.isFinite(m.intelligenceIndex)
                ? String(m.intelligenceIndex)
                : "—",
            ),
          ),
        ]
      : []),
    ...(models.some(
      (m) => typeof m.speedTokensPerSec === "number" && Number.isFinite(m.speedTokensPerSec),
    )
      ? [
          row(
            "Speed",
            models.map((m) =>
              typeof m.speedTokensPerSec === "number" && Number.isFinite(m.speedTokensPerSec)
                ? `${Math.round(m.speedTokensPerSec)} tok/s`
                : "—",
            ),
          ),
        ]
      : []),
    ...(models.some((m) => typeof m.ttftSeconds === "number" && Number.isFinite(m.ttftSeconds))
      ? [
          row(
            "TTFT",
            models.map((m) =>
              typeof m.ttftSeconds === "number" && Number.isFinite(m.ttftSeconds)
                ? `${m.ttftSeconds.toFixed(2)}s`
                : "—",
            ),
          ),
        ]
      : []),
    row(
      "Access",
      models.map((m) => formatAccessLabel(m.openWeights, m.license, "Closed")),
    ),
    row(
      "Release date",
      models.map((m) => (m.releasedAt && m.releasedAt !== "—" ? m.releasedAt : "—")),
    ),
    row(
      "Modality",
      models.map((m) => {
        const hasIn = m.modalitiesIn.length > 0;
        const hasOut = m.modalitiesOut.length > 0;
        return hasIn || hasOut
          ? `${hasIn ? m.modalitiesIn.join(", ") : "—"} → ${hasOut ? m.modalitiesOut.join(", ") : "—"}`
          : "—";
      }),
    ),
    row(
      "Price checked",
      models.map((m) => m.priceCheckedAt ?? "—"),
    ),
    rawRow(
      "Pricing source",
      models.map((m) => {
        const safeUrl = getSafeExternalUrl(m.priceSourceUrl);
        if (!safeUrl) return "—";
        const label = escapeMdCell(m.priceSourcePublisher?.trim() || "Source");
        const escapedUrl = safeUrl.replace(/\)/g, "%29").replace(/\|/g, "%7C");
        return `[${label}](${escapedUrl})`;
      }),
    ),
    row(
      "Best for",
      models.map((m) => resolveBestFor(m)),
    ),
  );

  const aligned = alignBenchmarks(models);
  for (const b of aligned) {
    lines.push(
      row(
        b.label,
        b.values.map((v) => (v ? v.scoreLabel : "—")),
      ),
    );
  }

  return lines.join("\n");
}
