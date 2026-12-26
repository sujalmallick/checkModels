import type { ModelItem } from "@/lib/data/types";
import {
  estimateWorkloadCost,
  formatSavingsPct,
  getModalityCategory,
  WORKLOAD_PRESETS,
} from "@/lib/calculator";
import { formatTokens } from "@/lib/pricing";

export interface DropInAlternative {
  model: ModelItem;
  monthlyUsd: number | null;
  savingsUsd: number | null;
  savingsPct: number | null;
  reasons: string[];
}

function isActiveModel(model: Pick<ModelItem, "status">): boolean {
  const status = model.status?.trim().toLowerCase();
  return !status || status === "active";
}

function hasRequiredInputModalities(source: ModelItem, candidate: ModelItem): boolean {
  const required = (source.modalitiesIn ?? [])
    .map((m) => m.trim().toLowerCase())
    .filter((m) => m === "image" || m === "audio" || m === "video");
  if (required.length === 0) return true;

  const supported = new Set((candidate.modalitiesIn ?? []).map((m) => m.trim().toLowerCase()));
  return required.every((mod) => supported.has(mod));
}

function hasCompatibleOutputModalities(source: ModelItem, candidate: ModelItem): boolean {
  const sourceOut = new Set((source.modalitiesOut ?? []).map((m) => m.trim().toLowerCase()));
  const candOut = (candidate.modalitiesOut ?? []).map((m) => m.trim().toLowerCase());
  // Prevent specialized audio/image/video generators (e.g. text+audio music models)
  // from appearing as drop-in replacements for plain text models.
  return !candOut.some(
    (mod) => (mod === "audio" || mod === "image" || mod === "video") && !sourceOut.has(mod),
  );
}

function matchesMinContext(source: ModelItem, candidate: ModelItem): boolean {
  if (source.contextTokens === null || source.contextTokens <= 0) return true;
  if (candidate.contextTokens === null || candidate.contextTokens <= 0) return false;
  return candidate.contextTokens >= source.contextTokens;
}

/**
 * Finds active drop-in replacement candidates matching output modality, required
 * input modalities, and at least the same context window as `source`.
 */
export function findDropInAlternatives(
  source: ModelItem,
  allModels: readonly ModelItem[],
  limit = 3,
): DropInAlternative[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (safeLimit === 0) return [];

  const sourceCategory = getModalityCategory(source);
  const sourceEstimate = estimateWorkloadCost(source, WORKLOAD_PRESETS.chat);
  const sourceMonthly =
    sourceEstimate.hasPricing && sourceEstimate.monthlyUsd !== null
      ? sourceEstimate.monthlyUsd
      : null;

  const candidates: DropInAlternative[] = [];

  for (const candidate of allModels) {
    if (candidate.slug === source.slug) continue;
    if (!isActiveModel(candidate)) continue;
    if (getModalityCategory(candidate) !== sourceCategory) continue;
    if (!hasCompatibleOutputModalities(source, candidate)) continue;
    if (!hasRequiredInputModalities(source, candidate)) continue;
    if (!matchesMinContext(source, candidate)) continue;

    const candEstimate = estimateWorkloadCost(candidate, WORKLOAD_PRESETS.chat);
    const candMonthly =
      candEstimate.hasPricing && candEstimate.monthlyUsd !== null ? candEstimate.monthlyUsd : null;

    let savingsUsd: number | null = null;
    let savingsPct: number | null = null;
    if (sourceMonthly !== null && candMonthly !== null && sourceMonthly > 0) {
      if (candMonthly >= sourceMonthly) continue;
      savingsUsd = sourceMonthly - candMonthly;
      savingsPct = (savingsUsd / sourceMonthly) * 100;
    } else if (sourceMonthly !== null && sourceMonthly > 0 && candMonthly === null) {
      // Don't suggest unpriced models when the source model has verified pricing.
      continue;
    }

    const reasons: string[] = [];
    if (savingsPct !== null && savingsPct > 0) {
      reasons.push(`${formatSavingsPct(savingsPct)} est. cost`);
    }
    if (candidate.contextTokens !== null) {
      reasons.push(`${formatTokens(candidate.contextTokens)} context`);
    }
    if (candidate.openWeights) {
      reasons.push("Open weights");
    }

    candidates.push({
      model: candidate,
      monthlyUsd: candMonthly,
      savingsUsd,
      savingsPct,
      reasons,
    });
  }

  candidates.sort((a, b) => {
    const aIntel =
      a.model.intelligenceIndex !== null && Number.isFinite(a.model.intelligenceIndex)
        ? a.model.intelligenceIndex
        : null;
    const bIntel =
      b.model.intelligenceIndex !== null && Number.isFinite(b.model.intelligenceIndex)
        ? b.model.intelligenceIndex
        : null;
    if (aIntel !== null || bIntel !== null) {
      if (aIntel === null) return 1;
      if (bIntel === null) return -1;
      if (bIntel !== aIntel) return bIntel - aIntel;
    }

    const aSavings = a.savingsPct !== null && Number.isFinite(a.savingsPct) ? a.savingsPct : null;
    const bSavings = b.savingsPct !== null && Number.isFinite(b.savingsPct) ? b.savingsPct : null;
    if (aSavings !== null || bSavings !== null) {
      if (aSavings === null) return 1;
      if (bSavings === null) return -1;
      if (bSavings !== aSavings) return bSavings - aSavings;
    }

    const dateCmp = (b.model.releasedAt ?? "").localeCompare(a.model.releasedAt ?? "");
    if (dateCmp !== 0) return dateCmp;

    return a.model.slug.localeCompare(b.model.slug);
  });

  return candidates.slice(0, safeLimit);
}
