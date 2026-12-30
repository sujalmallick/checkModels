import type { ModelItem } from "@/lib/data/types";
import {
  findCheaperAlternatives,
  formatSavingsPct,
  WORKLOAD_PRESETS,
  type WorkloadParams,
} from "@/lib/calculator";
import { formatTokens } from "@/lib/pricing";

export interface DropInAlternative {
  model: ModelItem;
  monthlyUsd: number | null;
  savingsUsd: number | null;
  savingsPct: number | null;
  reasons: string[];
}

/**
 * Finds active drop-in replacement candidates matching output modality, required
 * input modalities, and at least the same context window as `source`.
 * Delegates to the unified `findCheaperAlternatives` engine in `lib/calculator.ts`.
 */
export function findDropInAlternatives(
  source: ModelItem,
  allModels: readonly ModelItem[],
  limit = 3,
  params: WorkloadParams = WORKLOAD_PRESETS.chat,
): DropInAlternative[] {
  const results = findCheaperAlternatives(source, allModels, params, limit, {
    matchInputModalities: true,
    matchOutputModalities: true,
    minContextMatch: true,
  });

  return results.map((alt) => {
    const reasons: string[] = [];
    if (alt.savingsPct > 0) {
      reasons.push(`${formatSavingsPct(alt.savingsPct)} est. cost`);
    }
    if (alt.contextTokens !== null) {
      reasons.push(`${formatTokens(alt.contextTokens)} context`);
    }
    if (alt.model.openWeights) {
      reasons.push("Open weights");
    }

    return {
      model: alt.model,
      monthlyUsd: alt.monthlyUsd,
      savingsUsd: alt.savingsUsd,
      savingsPct: alt.savingsPct,
      reasons,
    };
  });
}
