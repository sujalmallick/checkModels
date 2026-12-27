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

function scoreForTask(model: ModelItem, task: PickerTask): number {
  const text = `${model.name} ${model.tier} ${model.bestFor} ${model.description}`.toLowerCase();
  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);

  let score = 0;
  if (
    task !== "cheap-bulk" &&
    typeof model.intelligenceIndex === "number" &&
    Number.isFinite(model.intelligenceIndex)
  ) {
    score += model.intelligenceIndex * 0.6;
  } else if (
    task === "cheap-bulk" &&
    typeof model.intelligenceIndex === "number" &&
    Number.isFinite(model.intelligenceIndex)
  ) {
    score += model.intelligenceIndex * 0.25;
  }

  const ctx =
    typeof model.contextTokens === "number" && Number.isFinite(model.contextTokens)
      ? model.contextTokens
      : 0;

  if (task === "coding") {
    if (
      model.scores.some(
        (s) => s.benchmarkSlug.includes("swe") || s.benchmarkSlug.includes("coding"),
      )
    ) {
      score += 25;
    }
    if (/\b(?:code|coding|agent|agentic|swe|reason(?:ing)?|developer)\b/i.test(text)) score += 15;
  } else if (task === "long-docs") {
    if (ctx >= 1_000_000) score += 35;
    else if (ctx >= 200_000) score += 18;
    if (/context|document|research|summary/i.test(text)) score += 10;
  } else if (task === "cheap-bulk") {
    if (blended !== null) score += Math.max(0, 60 - blended * 18);
    if (/fast|flash|mini|nano|haiku|volume|lite/i.test(text)) score += 15;
  } else {
    if (/everyday|general|chat|writing|balanced/i.test(text)) score += 18;
    if (blended !== null && blended <= 6) score += 12;
  }

  return score;
}

export function recommendModels(models: ModelItem[], input: UseCasePickerInput): ModelItem[] {
  let pool = models.filter(
    (m) => isActiveModel(m) && m.modalitiesOut.some((out) => out.trim().toLowerCase() === "text"),
  );

  if (input.privacy === "open") {
    pool = pool.filter((m) => m.openWeights);
  } else if (input.privacy === "api") {
    pool = pool.filter((m) => !m.openWeights);
  }

  if (input.budget === "under-1") {
    pool = pool.filter(
      (m) => m.outputPerMtok !== null && Number.isFinite(m.outputPerMtok) && m.outputPerMtok <= 1,
    );
  } else if (input.budget === "under-5") {
    pool = pool.filter(
      (m) => m.outputPerMtok !== null && Number.isFinite(m.outputPerMtok) && m.outputPerMtok <= 5,
    );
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
    facts.push(formatAccessLabel(model.openWeights, model.license));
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
