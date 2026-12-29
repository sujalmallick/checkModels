import type { ModelItem } from "@/lib/data/types";
import { formatAccessLabel } from "@/lib/model-display";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";

export type PickerTask = "coding" | "chat" | "long-docs" | "cheap-bulk";
export type PickerPrivacy = "any" | "api" | "open";
export type PickerBudget = "any" | "under-1" | "under-5";

export interface UseCasePickerInput {
  task: PickerTask;
  privacy: PickerPrivacy;
  budget: PickerBudget;
}

const CODING_BENCHMARK_SLUGS = [
  "livebench-agentic-coding",
  "livebench-coding",
  "aa-coding-index",
  "swe-bench-verified",
] as const;

export function mapUseCaseSlugToTask(slug: string): PickerTask {
  if (slug === "long-context") return "long-docs";
  if (slug === "cheapest-high-volume") return "cheap-bulk";
  if (slug === "coding-agents") return "coding";
  return "chat";
}

function isActiveModel(model: Pick<ModelItem, "status">): boolean {
  const status = model.status?.trim().toLowerCase();
  return !status || status === "active";
}

function finiteOrZero(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function getBestCodingBenchmarkScore(model: ModelItem): number | null {
  let best: number | null = null;
  for (const slug of CODING_BENCHMARK_SLUGS) {
    const match = model.scores.find((s) => s.benchmarkSlug === slug);
    if (match && typeof match.valueNum === "number" && Number.isFinite(match.valueNum)) {
      if (best === null || match.valueNum > best) {
        best = match.valueNum;
      }
    }
  }
  return best;
}

function scoreForTask(model: ModelItem, task: PickerTask): number {
  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const intel =
    typeof model.intelligenceIndex === "number" && Number.isFinite(model.intelligenceIndex)
      ? model.intelligenceIndex
      : 0;
  const ctx = finiteOrZero(model.contextTokens);
  const speed = finiteOrZero(model.speedTokensPerSec);

  if (task === "coding") {
    const codingScore = getBestCodingBenchmarkScore(model);
    if (codingScore !== null) {
      return codingScore * 0.7 + intel * 0.3;
    }
    return intel * 0.5;
  }

  if (task === "long-docs") {
    let contextFit = 0;
    if (ctx >= 1_000_000) contextFit = 40;
    else if (ctx >= 200_000) contextFit = 25;
    else if (ctx >= 100_000) contextFit = 12;
    return contextFit + intel * 0.5;
  }

  if (task === "cheap-bulk") {
    const costFit = blended !== null ? Math.max(0, 60 - blended * 18) : 0;
    const speedFit = Math.min(15, speed / 20);
    return costFit + speedFit + intel * 0.25;
  }

  // chat / general everyday tasks
  const valueFit = blended !== null ? Math.max(0, 20 - blended * 2) : 0;
  const speedFit = Math.min(10, speed / 30);
  return intel * 0.6 + valueFit + speedFit;
}

export function recommendModels(models: ModelItem[], input: UseCasePickerInput): ModelItem[] {
  let pool = models.filter(
    (m) => isActiveModel(m) && m.modalitiesOut.some((out) => out.trim().toLowerCase() === "text"),
  );

  if (input.privacy === "open") {
    pool = pool.filter((m) => m.openWeights);
  } else if (input.privacy === "api") {
    // Include both proprietary and API-hosted open-weights models that expose an API ID.
    pool = pool.filter((m) => Boolean(m.apiId?.trim()));
  }

  if (input.budget === "under-1" || input.budget === "under-5") {
    const maxBlended = input.budget === "under-1" ? 1 : 5;
    pool = pool.filter((m) => {
      const blended = computeBlendedPrice(m.inputPerMtok, m.outputPerMtok);
      return blended !== null && blended <= maxBlended;
    });
  }

  return [...pool]
    .sort((a, b) => {
      const diff = scoreForTask(b, input.task) - scoreForTask(a, input.task);
      if (diff !== 0) return diff;
      return a.slug.localeCompare(b.slug);
    })
    .slice(0, 3);
}

/**
 * Generates a short plain-language summary explaining why a recommended model
 * matches the user's picker selections using only verified model attributes.
 */
export function explainModelPick(model: ModelItem, input: UseCasePickerInput): string {
  const facts: string[] = [];

  if (typeof model.intelligenceIndex === "number" && Number.isFinite(model.intelligenceIndex)) {
    facts.push(`Intelligence ${model.intelligenceIndex}`);
  }
  if (
    input.task === "long-docs" ||
    (model.contextTokens !== null &&
      Number.isFinite(model.contextTokens) &&
      model.contextTokens >= 200_000)
  ) {
    if (model.contextTokens !== null && Number.isFinite(model.contextTokens)) {
      facts.push(`${formatTokens(model.contextTokens)} window`);
    }
  }
  if (typeof model.speedTokensPerSec === "number" && Number.isFinite(model.speedTokensPerSec)) {
    facts.push(`${Math.round(model.speedTokensPerSec)} tok/s`);
  }
  if (model.openWeights) {
    facts.push(
      input.privacy === "api"
        ? "API + open weights"
        : formatAccessLabel(model.openWeights, model.license),
    );
  } else if (input.privacy === "api") {
    facts.push("Managed API");
  }
  if (
    facts.length < 3 &&
    model.inputPerMtok !== null &&
    model.outputPerMtok !== null &&
    Number.isFinite(model.inputPerMtok) &&
    Number.isFinite(model.outputPerMtok) &&
    (input.task === "cheap-bulk" || input.budget !== "any")
  ) {
    facts.push(`${formatPrice(model.inputPerMtok)} / ${formatPrice(model.outputPerMtok)} per 1M`);
  }

  return facts.length > 0 ? facts.slice(0, 3).join(" · ") : model.bestFor;
}
