import type { ModelItem } from "@/lib/data/types";
import { formatTokens } from "@/lib/pricing";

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

function scoreForTask(model: ModelItem, task: PickerTask): number {
  const text = `${model.name} ${model.tier} ${model.bestFor} ${model.description}`.toLowerCase();
  const blended =
    model.inputPerMtok !== null && model.outputPerMtok !== null
      ? (3 * model.inputPerMtok + model.outputPerMtok) / 4
      : null;

  let score = 0;
  if (model.intelligenceIndex !== null && model.intelligenceIndex !== undefined) {
    score += model.intelligenceIndex * 0.6;
  }

  if (task === "coding") {
    if (
      model.scores.some(
        (s) => s.benchmarkSlug.includes("swe") || s.benchmarkSlug.includes("coding"),
      )
    ) {
      score += 25;
    }
    if (/code|coding|agent|swe|reason|opus|sonnet|gpt|deepseek/i.test(text)) score += 15;
  } else if (task === "long-docs") {
    if ((model.contextTokens ?? 0) >= 1_000_000) score += 35;
    else if ((model.contextTokens ?? 0) >= 200_000) score += 18;
    if (/context|document|research|summary/i.test(text)) score += 10;
  } else if (task === "cheap-bulk") {
    if (blended !== null) score += Math.max(0, 40 - blended * 12);
    if (/fast|flash|mini|nano|haiku|volume|lite/i.test(text)) score += 15;
  } else {
    if (/everyday|general|chat|writing|balanced/i.test(text)) score += 18;
    if (blended !== null && blended <= 6) score += 12;
  }

  return score;
}

export function recommendModels(models: ModelItem[], input: UseCasePickerInput): ModelItem[] {
  let pool = models.filter((m) => m.status !== "deprecated");

  if (input.privacy === "open") {
    pool = pool.filter((m) => m.openWeights);
  } else if (input.privacy === "api") {
    pool = pool.filter((m) => !m.openWeights);
  }

  if (input.budget === "under-1") {
    pool = pool.filter((m) => m.outputPerMtok !== null && m.outputPerMtok <= 1);
  } else if (input.budget === "under-5") {
    pool = pool.filter((m) => m.outputPerMtok !== null && m.outputPerMtok <= 5);
  }

  return [...pool]
    .sort((a, b) => scoreForTask(b, input.task) - scoreForTask(a, input.task))
    .slice(0, 3);
}

/**
 * Generates a short plain-language summary explaining why a recommended model
 * matches the user's picker selections using only verified model attributes.
 */
export function explainModelPick(model: ModelItem, input: UseCasePickerInput): string {
  const facts: string[] = [];

  if (model.intelligenceIndex !== null && model.intelligenceIndex !== undefined) {
    facts.push(`Intelligence ${model.intelligenceIndex}`);
  }
  if (
    input.task === "long-docs" ||
    (model.contextTokens !== null && model.contextTokens >= 200_000)
  ) {
    if (model.contextTokens !== null) {
      facts.push(`${formatTokens(model.contextTokens)} window`);
    }
  }
  if (model.speedTokensPerSec !== null && model.speedTokensPerSec !== undefined) {
    facts.push(`${Math.round(model.speedTokensPerSec)} tok/s`);
  }
  if (model.openWeights) {
    facts.push(model.license ? `Open weights (${model.license})` : "Open weights");
  } else if (input.privacy === "api") {
    facts.push("Managed API");
  }
  if (
    facts.length < 3 &&
    model.inputPerMtok !== null &&
    model.outputPerMtok !== null &&
    (input.task === "cheap-bulk" || input.budget !== "any")
  ) {
    facts.push(`$${model.inputPerMtok} / $${model.outputPerMtok} per 1M`);
  }

  return facts.length > 0 ? facts.slice(0, 3).join(" · ") : model.bestFor;
}
