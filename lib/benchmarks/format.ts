import type { BenchmarkScoreItem } from "@/lib/data/types";

export interface ExpandedBenchmarkItem {
  key: string;
  benchmarkSlug: string;
  name: string;
  scoreLabel: string;
  detailNote: string | null;
  barPct: number | null;
  numericValue: number | null;
  isPercentage: boolean;
  kind: "independent" | "lab";
  publisher: string;
  sourceUrl: string;
  measuredAt: string;
}

const ZERO_TO_HUNDRED_NAME_PATTERNS = [
  /^(?:gpt-[\d.]+\s+\w+\s+on\s+)?artificial analysis(?:\s+intelligence)?\s+index$/i,
  /^aa coding agent index$/i,
];

function isExplicitZeroToHundredScale(
  benchmarkSlug: string,
  name: string,
  unit: string | null,
): boolean {
  if (benchmarkSlug === "aa-intelligence-index" || benchmarkSlug.startsWith("livebench-")) {
    return true;
  }
  if (unit === "/100" || unit === "0-100" || unit === "score (0-100)" || unit === "score (0–100)") {
    return true;
  }
  const trimmed = name.trim();
  return ZERO_TO_HUNDRED_NAME_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function computeBarPct(params: {
  benchmarkSlug: string;
  name: string;
  scoreLabel: string;
  numericValue: number | null;
  unit: string | null;
}): { barPct: number | null; isPercentage: boolean } {
  const { benchmarkSlug, name, scoreLabel, numericValue, unit } = params;
  const isPercentage = unit === "%" || scoreLabel.trim().endsWith("%");
  if (numericValue === null || !Number.isFinite(numericValue)) {
    return { barPct: null, isPercentage };
  }

  const zeroToHundred = isExplicitZeroToHundredScale(benchmarkSlug, name, unit);
  if ((isPercentage || zeroToHundred) && numericValue >= 0 && numericValue <= 100) {
    return {
      barPct: Math.round(numericValue * 100) / 100,
      isPercentage,
    };
  }

  return { barPct: null, isPercentage };
}

function parseFormattedNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function stripOuterParens(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    // Only strip outer parens when the opening '(' closes at the very end.
    let depth = 0;
    for (let i = 0; i < trimmed.length; i += 1) {
      if (trimmed[i] === "(") depth += 1;
      else if (trimmed[i] === ")") depth -= 1;
      if (depth === 0 && i < trimmed.length - 1) {
        return trimmed;
      }
    }
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function cleanDetailNote(raw: string): string | null {
  const trimmed = raw.replace(/^[,;·:\s]+/, "").trim();
  if (!trimmed) return null;
  return stripOuterParens(trimmed);
}

/**
 * Finds the first colon outside parentheses so "(Opus 5.5: 74.2)" isn't treated as a key-value split.
 */
function splitTopLevelColon(text: string): [string, string] | null {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === ":" && depth === 0) {
      const next = text[i + 1];
      if (next === " " || next === undefined) {
        const left = text.slice(0, i).trim();
        const right = text.slice(i + 1).trim();
        if (left && right) return [left, right];
      }
    }
  }
  return null;
}

function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === "," && depth === 0) {
      const chunk = text.slice(start, i).trim();
      if (chunk) parts.push(chunk);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function looksLikeLabSubMetric(chunk: string): boolean {
  // Must start with an uppercase/alphanumeric benchmark name and contain a metric number/% or delta.
  if (!/^[A-Z0-9]/.test(chunk)) return false;
  return /\b\d+(?:\.\d+)?%?(?:\s*pts)?\b/i.test(chunk);
}

interface ParsedValue {
  scoreLabel: string;
  detailNote: string | null;
  numericValue: number | null;
  unit: string | null;
}

function extractScoreAndDetail(rawValue: string): ParsedValue {
  const trimmed = rawValue.trim();

  // Case 1: Leading rank followed by numeric score, e.g. "#2, 1,336 at median $2.82/task (20 Nov)"
  const rankThenNum = trimmed.match(/^(#\d+)\s*,\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(%)?(.*)$/);
  if (rankThenNum) {
    const [, rank, numStr, pct, rest] = rankThenNum;
    const scoreLabel = `${numStr}${pct ?? ""}`;
    const tail = cleanDetailNote(rest ?? "");
    const detailNote = tail ? `${rank}, ${tail}` : rank!;
    return {
      scoreLabel,
      detailNote,
      numericValue: parseFormattedNumber(numStr!),
      unit: pct ? "%" : null,
    };
  }

  // Case 2: Leading "about <num> tokens/s ..."
  const aboutSpeed = trimmed.match(
    /^about\s+(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(tokens\/s(?:ec)?|tok\/s)(.*)$/i,
  );
  if (aboutSpeed) {
    const [, numStr, , rest] = aboutSpeed;
    return {
      scoreLabel: `~${numStr} tok/s`,
      detailNote: cleanDetailNote(rest ?? ""),
      numericValue: parseFormattedNumber(numStr!),
      unit: "tok/s",
    };
  }

  // Case 3: Leading numeric metric, e.g. "1,448, #1 (18 Nov)", "81.17% standard, ...", "16.3 of 21 ..."
  const leadingNum = trimmed.match(
    /^(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\+|%)?(?:\s+of\s+(\d+(?:\.\d+)?))?(?:\s+(?:output\s+)?(tokens\/s(?:ec)?|tok\/s))?(.*)$/i,
  );
  if (leadingNum) {
    const [, numStr, suffix, denom, speedUnit, rest] = leadingNum;
    let scoreLabel = `${numStr}${suffix ?? ""}`;
    let unit: string | null = suffix === "%" ? "%" : null;

    if (denom) {
      scoreLabel = `${numStr} / ${denom}`;
    } else if (speedUnit) {
      scoreLabel = `${numStr}${suffix === "+" ? "+" : ""} tok/s`;
      unit = "tok/s";
    }

    return {
      scoreLabel,
      detailNote: cleanDetailNote(rest ?? ""),
      numericValue: parseFormattedNumber(numStr!),
      unit,
    };
  }

  // Case 4: Leading rank without numeric score, e.g. "#3 (Max)"
  const rankOnly = trimmed.match(/^(#\d+)\b(.*)$/);
  if (rankOnly) {
    const [, rank, rest] = rankOnly;
    return {
      scoreLabel: rank!,
      detailNote: cleanDetailNote(rest ?? ""),
      numericValue: null,
      unit: null,
    };
  }

  // Case 5: Prose value
  return {
    scoreLabel: "Note",
    detailNote: trimmed,
    numericValue: null,
    unit: null,
  };
}

function parseLabSubMetric(
  chunk: string,
  base: BenchmarkScoreItem,
  key: string,
): ExpandedBenchmarkItem {
  const trimmed = chunk.trim();

  // Pattern A: "#1 on CursorBench 4.0 [among open models]"
  const rankOnBench = trimmed.match(/^(#\d+)\s+on\s+(.+?)(?:\s+(among\s+.+))?$/i);
  if (rankOnBench) {
    const [, rank, benchName, tail] = rankOnBench;
    return {
      key,
      benchmarkSlug: base.benchmarkSlug,
      name: benchName!.trim(),
      scoreLabel: rank!,
      detailNote: cleanDetailNote(tail ?? ""),
      barPct: null,
      numericValue: null,
      isPercentage: false,
      kind: "lab",
      publisher: base.publisher,
      sourceUrl: base.sourceUrl,
      measuredAt: base.measuredAt,
    };
  }

  // Pattern B: "<Name> up/down <num> pts <rest>" e.g. "GDPval v2 up 6.2 pts with 22% fewer output tokens"
  const deltaMatch = trimmed.match(/^(.+?)\s+(up|down|\+)\s*(\d+(?:\.\d+)?)\s*(pts?|%)(.*)$/i);
  if (deltaMatch) {
    const [, benchName, dir, numStr, unitWord, rest] = deltaMatch;
    const isDown = dir!.toLowerCase() === "down";
    const prefix = isDown ? "-" : "+";
    const parsedNum = parseFormattedNumber(numStr!);
    const scoreLabel = `${prefix}${numStr}${unitWord === "%" ? "%" : ` ${unitWord}`}`;
    return {
      key,
      benchmarkSlug: base.benchmarkSlug,
      name: benchName!.trim(),
      scoreLabel,
      detailNote: cleanDetailNote(rest ?? ""),
      barPct: null,
      numericValue: parsedNum === null ? null : isDown ? -parsedNum : parsedNum,
      isPercentage: unitWord === "%",
      kind: "lab",
      publisher: base.publisher,
      sourceUrl: base.sourceUrl,
      measuredAt: base.measuredAt,
    };
  }

  // Pattern C: "<Name> <num>%? [(detail)]" e.g. "FrontierCode 2.0 49.1%", "DeepSWE v1.1 75.7 (Opus 5.5: 74.2)"
  const nameAndScore = trimmed.match(
    /^([A-Z][A-Za-z0-9\s._-]*)\s+(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(%)?(?:\s*(\(.*))?$/,
  );
  if (nameAndScore) {
    const [, benchName, numStr, pct, rest] = nameAndScore;
    const name = benchName!.trim();
    const scoreLabel = `${numStr}${pct ?? ""}`;
    const numericValue = parseFormattedNumber(numStr!);
    const unit = pct ? "%" : null;
    const { barPct, isPercentage } = computeBarPct({
      benchmarkSlug: base.benchmarkSlug,
      name,
      scoreLabel,
      numericValue,
      unit,
    });
    return {
      key,
      benchmarkSlug: base.benchmarkSlug,
      name,
      scoreLabel,
      detailNote: cleanDetailNote(rest ?? ""),
      barPct,
      numericValue,
      isPercentage,
      kind: "lab",
      publisher: base.publisher,
      sourceUrl: base.sourceUrl,
      measuredAt: base.measuredAt,
    };
  }

  // Fallback prose inside Lab-reported
  return {
    key,
    benchmarkSlug: base.benchmarkSlug,
    name: "Lab-reported",
    scoreLabel: "Note",
    detailNote: trimmed,
    barPct: null,
    numericValue: null,
    isPercentage: false,
    kind: "lab",
    publisher: base.publisher,
    sourceUrl: base.sourceUrl,
    measuredAt: base.measuredAt,
  };
}

function expandSegment(
  segment: string,
  base: BenchmarkScoreItem,
  keyPrefix: string,
  nextIdx: () => number,
): ExpandedBenchmarkItem[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];

  const colonPair = splitTopLevelColon(trimmed);
  if (!colonPair) {
    return [
      {
        key: `${keyPrefix}-${nextIdx()}`,
        benchmarkSlug: base.benchmarkSlug,
        name: base.benchmarkName,
        scoreLabel: "—",
        detailNote: trimmed,
        barPct: null,
        numericValue: null,
        isPercentage: false,
        kind: base.kind,
        publisher: base.publisher,
        sourceUrl: base.sourceUrl,
        measuredAt: base.measuredAt,
      },
    ];
  }

  const [rawLabel, rawValue] = colonPair;

  // "Lab-reported: A 49.1%, B 41.3%" or "Lab-reported: #1 on CursorBench 4.0"
  if (/^lab-reported$/i.test(rawLabel)) {
    const commaParts = splitTopLevelCommas(rawValue);
    if (commaParts.length >= 2 && commaParts.every(looksLikeLabSubMetric)) {
      return commaParts.map((part) => parseLabSubMetric(part, base, `${keyPrefix}-${nextIdx()}`));
    }
    return [parseLabSubMetric(rawValue, base, `${keyPrefix}-${nextIdx()}`)];
  }

  // "Lab-reported FrontierCode 2.0: 45.5%"
  const isLabPrefixed = /^lab-reported\s+/i.test(rawLabel);
  const name = isLabPrefixed ? rawLabel.replace(/^lab-reported\s+/i, "").trim() : rawLabel;
  const parsed = extractScoreAndDetail(rawValue);
  const { barPct, isPercentage } = computeBarPct({
    benchmarkSlug: base.benchmarkSlug,
    name,
    scoreLabel: parsed.scoreLabel,
    numericValue: parsed.numericValue,
    unit: parsed.unit,
  });

  return [
    {
      key: `${keyPrefix}-${nextIdx()}`,
      benchmarkSlug: base.benchmarkSlug,
      name,
      scoreLabel: parsed.scoreLabel,
      detailNote: parsed.detailNote,
      barPct,
      numericValue: parsed.numericValue,
      isPercentage,
      kind: isLabPrefixed ? "lab" : base.kind,
      publisher: base.publisher,
      sourceUrl: base.sourceUrl,
      measuredAt: base.measuredAt,
    },
  ];
}

function shouldExpandCompound(score: BenchmarkScoreItem): boolean {
  if (
    score.benchmarkSlug === "seed-reported-notes" ||
    score.benchmarkName.trim().toLowerCase() === "reported benchmarks"
  ) {
    return true;
  }

  if (score.valueNum !== null) {
    return false;
  }

  if (score.valueText.includes("·")) {
    const segments = score.valueText
      .split(/\s*·\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    return segments.length > 1 && segments.some((seg) => splitTopLevelColon(seg) !== null);
  }

  return false;
}

/**
 * Expands compound benchmark entries (e.g. `seed-reported-notes` / `Reported Benchmarks`)
 * into clean, individual rows while keeping single-metric benchmarks intact.
 */
export function expandBenchmarkScores(scores: BenchmarkScoreItem[]): ExpandedBenchmarkItem[] {
  const results: ExpandedBenchmarkItem[] = [];

  for (let scoreIdx = 0; scoreIdx < scores.length; scoreIdx += 1) {
    const score = scores[scoreIdx]!;
    const keyPrefix = `${score.benchmarkSlug}-${score.measuredAt}-${scoreIdx}`;

    if (shouldExpandCompound(score)) {
      const segments = score.valueText
        .split(/\s*·\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      let subIdx = 0;
      const nextIdx = () => {
        const current = subIdx;
        subIdx += 1;
        return current;
      };
      for (const seg of segments) {
        results.push(...expandSegment(seg, score, keyPrefix, nextIdx));
      }
      continue;
    }

    const numericFromText =
      score.valueNum ??
      (() => {
        const m = score.valueText.trim().match(/^(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*%?$/);
        return m ? parseFormattedNumber(m[1]!) : null;
      })();

    const { barPct, isPercentage } = computeBarPct({
      benchmarkSlug: score.benchmarkSlug,
      name: score.benchmarkName,
      scoreLabel: score.valueText,
      numericValue: numericFromText,
      unit: score.unit,
    });

    results.push({
      key: keyPrefix,
      benchmarkSlug: score.benchmarkSlug,
      name: score.benchmarkName,
      scoreLabel: score.valueText,
      detailNote: null,
      barPct,
      numericValue: numericFromText,
      isPercentage,
      kind: score.kind,
      publisher: score.publisher,
      sourceUrl: score.sourceUrl,
      measuredAt: score.measuredAt,
    });
  }

  return results;
}
