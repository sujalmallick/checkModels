import { z } from "zod";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import {
  LIVEBENCH_CATEGORY_MAP,
  LIVEBENCH_FALLBACK_DATE,
  LIVEBENCH_GITHUB_REPO,
  LIVEBENCH_PUBLISHER,
  LIVEBENCH_SOURCE_URL,
  type LiveBenchCategoryMeta,
} from "@/lib/benchmarks/livebench-constants";

export {
  LIVEBENCH_CATEGORY_MAP,
  LIVEBENCH_FALLBACK_DATE,
  LIVEBENCH_GITHUB_REPO,
  LIVEBENCH_PUBLISHER,
  LIVEBENCH_SOURCE_URL,
  type LiveBenchCategoryMeta,
};

const LIVEBENCH_FETCH_TIMEOUT_MS = 15_000;
const LIVEBENCH_MAX_BYTES = 10 * 1024 * 1024;
const LIVEBENCH_TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const CategoriesSchema = z.record(z.string().min(1), z.array(z.string().min(1)));
const ScoreNumberSchema = z.number().finite().min(0).max(100);

export interface LiveBenchParsedRow {
  upstreamModel: string;
  scoresBySlug: Record<string, number>;
}

export interface LiveBenchParsedSnapshot {
  snapshotDate: string; // YYYY-MM-DD
  categories: LiveBenchCategoryMeta[];
  rows: LiveBenchParsedRow[];
  droppedValues: number;
}

/**
 * RFC-4180 CSV line parser supporting quoted fields and escaped double quotes.
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function slugifyCategory(upstreamKey: string): string {
  return `livebench-${upstreamKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return Number((total / values.length).toFixed(2));
}

export function parseLiveBenchSnapshot(
  categoriesJson: unknown,
  csvText: string,
  snapshotDateRaw: string,
): LiveBenchParsedSnapshot {
  const parsedCategories = CategoriesSchema.parse(categoriesJson);
  const snapshotDate = snapshotDateRaw.replace(/_/g, "-");

  if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshotDate)) {
    throw new Error(`Invalid LiveBench snapshot date: ${snapshotDateRaw}`);
  }
  const parsedDate = new Date(`${snapshotDate}T00:00:00Z`);
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== snapshotDate
  ) {
    throw new Error(`Invalid LiveBench calendar date: ${snapshotDateRaw}`);
  }

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return { snapshotDate, categories: [], rows: [], droppedValues: 0 };
  }

  const headers = parseCsvLine(lines[0]!);
  const modelIdx = headers.indexOf("model");
  if (modelIdx < 0) {
    throw new Error("LiveBench CSV missing required 'model' column.");
  }

  const colIndex = new Map<string, number>();
  headers.forEach((h, i) => colIndex.set(h, i));

  // Build active categories (auto-detects future "Design" or new upstream categories)
  const knownByKey = new Map(LIVEBENCH_CATEGORY_MAP.map((c) => [c.upstreamKey, c]));
  const activeCategories: LiveBenchCategoryMeta[] = [];
  for (const upstreamKey of Object.keys(parsedCategories)) {
    const known = knownByKey.get(upstreamKey);
    activeCategories.push(
      known ?? {
        slug: slugifyCategory(upstreamKey),
        label: upstreamKey,
        upstreamKey,
        description: `Unweighted average across LiveBench ${upstreamKey} subtasks.`,
      },
    );
  }

  const overallMeta = LIVEBENCH_CATEGORY_MAP[0]!;
  const rows: LiveBenchParsedRow[] = [];
  let droppedValues = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]!);
    const upstreamModel = cells[modelIdx]?.trim();
    if (!upstreamModel) continue;

    const scoresBySlug: Record<string, number> = {};
    const categoryMeans: number[] = [];

    for (const cat of activeCategories) {
      const subtasks = parsedCategories[cat.upstreamKey] ?? [];
      const vals: number[] = [];
      for (const task of subtasks) {
        const idx = colIndex.get(task);
        if (idx === undefined) continue;
        const rawCell = cells[idx];
        if (!rawCell) continue;
        const num = Number(rawCell);
        const checked = ScoreNumberSchema.safeParse(num);
        if (!checked.success) {
          droppedValues += 1;
          continue;
        }
        vals.push(checked.data);
      }
      const catMean = mean(vals);
      if (catMean !== null) {
        scoresBySlug[cat.slug] = catMean;
        categoryMeans.push(catMean);
      }
    }

    const overall = mean(categoryMeans);
    if (overall !== null) {
      scoresBySlug[overallMeta.slug] = overall;
    }

    if (Object.keys(scoresBySlug).length > 0) {
      rows.push({ upstreamModel, scoresBySlug });
    }
  }

  return {
    snapshotDate,
    categories: activeCategories.length > 0 ? [overallMeta, ...activeCategories] : [],
    rows,
    droppedValues,
  };
}

/**
 * Normalizes a model identifier conservatively so distinct versions
 * (e.g. `claude-opus-4-5` vs `claude-opus-4-6`) never collide.
 */
export function normalizeLiveBenchModelKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-\d{8}(?=-|$)/g, "")
    .replace(/(?:-(?:thinking|auto|high|medium|low|xhigh|minimal|effort|\d+k))+$/g, "")
    .replace(/^-|-$/g, "");
}

export function matchLiveBenchModelSlug(
  upstreamModel: string,
  catalogSlugs: string[],
): string | null {
  const exact = catalogSlugs.find((s) => s.toLowerCase() === upstreamModel.trim().toLowerCase());
  if (exact) return exact;

  const normUpstream = normalizeLiveBenchModelKey(upstreamModel);
  if (!normUpstream) return null;

  const exactMatches = catalogSlugs.filter((s) => normalizeLiveBenchModelKey(s) === normUpstream);
  if (exactMatches.length === 1) return exactMatches[0]!;

  return null;
}

/**
 * Ranks reasoning-effort variants so duplicate rows mapping to the same model
 * (e.g. `gpt-5.5`, `gpt-5.5-high`, `gpt-5.5-xhigh`) deterministically select
 * the highest effort variant rather than depending on CSV row order.
 */
export function getLiveBenchEffortRank(upstreamModel: string): number {
  const s = upstreamModel.trim().toLowerCase();
  if (/(?:^|-)xhigh(?:-|$)/.test(s)) return 4;
  if (/(?:^|-)high(?:-|$)/.test(s)) return 3;
  if (/(?:^|-)medium(?:-|$)/.test(s)) return 2;
  if (/(?:^|-)low(?:-|$)/.test(s) || /(?:^|-)minimal(?:-|$)/.test(s)) return 1;
  return 0;
}

export function deduplicateLiveBenchMatches<T extends { slug: string; upstreamModel: string }>(
  matches: T[],
): T[] {
  const bestBySlug = new Map<string, T>();
  for (const item of matches) {
    const existing = bestBySlug.get(item.slug);
    if (
      !existing ||
      getLiveBenchEffortRank(item.upstreamModel) > getLiveBenchEffortRank(existing.upstreamModel)
    ) {
      bestBySlug.set(item.slug, item);
    }
  }
  return Array.from(bestBySlug.values());
}

export interface LiveBenchFetchedSnapshot extends LiveBenchParsedSnapshot {
  usedFallbackDate: boolean;
  warnings: string[];
}

async function fetchLiveBenchTextWithRetry(
  url: string,
  headers: Record<string, string>,
  maxRetries = 2,
  baseDelayMs = 250,
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "checkModelsSync/1.0",
          ...headers,
        },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(LIVEBENCH_FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        const err = new Error(`LiveBench fetch failed (${res.status}) for ${url}`);
        if (LIVEBENCH_TRANSIENT_STATUSES.has(res.status) && attempt < maxRetries) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
          continue;
        }
        throw err;
      }
      const cl = Number(res.headers.get("content-length") ?? 0);
      if (Number.isFinite(cl) && cl > LIVEBENCH_MAX_BYTES) {
        throw new Error(`LiveBench response exceeded ${LIVEBENCH_MAX_BYTES} bytes`);
      }
      const bounded = await readBoundedText(
        res as unknown as Request,
        LIVEBENCH_MAX_BYTES,
        LIVEBENCH_FETCH_TIMEOUT_MS,
      );
      if (!bounded.ok) {
        if (bounded.reason === "too_large") {
          throw new Error(`LiveBench body exceeded ${LIVEBENCH_MAX_BYTES} bytes`);
        }
        throw new Error(`LiveBench body read failed for ${url}`);
      }
      return bounded.text;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : "";
      const nonRetryable = /failed \(4\d\d\)/.test(msg) && !/failed \((408|429)\)/.test(msg);
      const sizeErr = /exceeded \d+ bytes/.test(msg);
      if (nonRetryable || sizeErr || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("LiveBench fetch failed");
}

export async function fetchLatestLiveBenchSnapshot(): Promise<LiveBenchFetchedSnapshot> {
  let snapshotDateRaw = LIVEBENCH_FALLBACK_DATE;
  let usedFallbackDate = false;
  const warnings: string[] = [];

  try {
    const bodyText = await fetchLiveBenchTextWithRetry(
      `https://api.github.com/repos/${LIVEBENCH_GITHUB_REPO}/contents/public`,
      { Accept: "application/vnd.github+json" },
    );
    const files = JSON.parse(bodyText) as Array<{ name?: string }>;
    const dates = files
      .map((f) => f.name ?? "")
      .map((name) => /^table_(\d{4}_\d{2}_\d{2})\.csv$/.exec(name)?.[1] ?? null)
      .filter((d): d is string => d !== null)
      .sort();
    if (dates.length > 0) {
      snapshotDateRaw = dates[dates.length - 1]!;
    } else {
      usedFallbackDate = true;
      warnings.push(
        `No dated table_YYYY_MM_DD.csv files found in GitHub listing; fell back to ${LIVEBENCH_FALLBACK_DATE}.`,
      );
    }
  } catch (err) {
    usedFallbackDate = true;
    warnings.push(
      `GitHub snapshot discovery failed (${err instanceof Error ? err.message : "unknown"}); fell back to ${LIVEBENCH_FALLBACK_DATE}.`,
    );
  }

  const base = `https://raw.githubusercontent.com/${LIVEBENCH_GITHUB_REPO}/main/public`;
  const [catText, csvText] = await Promise.all([
    fetchLiveBenchTextWithRetry(`${base}/categories_${snapshotDateRaw}.json`, {
      Accept: "application/json",
    }),
    fetchLiveBenchTextWithRetry(`${base}/table_${snapshotDateRaw}.csv`, {
      Accept: "text/csv, text/plain",
    }),
  ]);

  const categoriesJson = JSON.parse(catText) as unknown;
  const parsed = parseLiveBenchSnapshot(categoriesJson, csvText, snapshotDateRaw);
  return { ...parsed, usedFallbackDate, warnings };
}
