import { companyNameKey, isMergedModelStatus, stripVendorApiId } from "@/lib/model-identity";

export interface DuplicateCandidate {
  id: number;
  slug: string;
  name: string;
  apiId: string | null;
  companySlug: string;
  companyName: string;
  status: string | null;
  contextTokens: number | null;
  maxOutputTokens: number | null;
  cachedInputPerMtok: number | null;
  inputPerMtok: number | null;
  outputPerMtok: number | null;
}

function completenessScore(model: DuplicateCandidate): number {
  let score = 0;
  if (model.apiId?.includes("/")) score += 8;
  if (model.contextTokens !== null) score += 2;
  if (model.maxOutputTokens !== null) score += 2;
  if (model.cachedInputPerMtok !== null) score += 2;
  if (model.inputPerMtok !== null && model.outputPerMtok !== null) score += 1;
  if (!(model.inputPerMtok === 0 && model.outputPerMtok === 0)) score += 1;
  return score;
}

export function pickCanonicalDuplicate(models: DuplicateCandidate[]): DuplicateCandidate {
  return [...models].sort((a, b) => {
    const scoreDiff = completenessScore(b) - completenessScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return a.slug.localeCompare(b.slug);
  })[0]!;
}

/**
 * Groups active catalog rows that share a company and either a vendor-stripped
 * API id or a normalized display name. Already-merged rows are ignored.
 */
export function groupDuplicateModels(models: DuplicateCandidate[]): DuplicateCandidate[][] {
  const active = models.filter((m) => !isMergedModelStatus(m.status));
  const parent = new Map<number, number>();
  const find = (id: number): number => {
    const current = parent.get(id) ?? id;
    if (current !== id) {
      const root = find(current);
      parent.set(id, root);
      return root;
    }
    return id;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  const byApi = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const model of active) {
    parent.set(model.id, model.id);
    const stripped = stripVendorApiId(model.apiId, model.companySlug);
    if (stripped) {
      const key = `${model.companySlug}::api::${stripped}`;
      const existing = byApi.get(key);
      if (existing !== undefined) union(existing, model.id);
      else byApi.set(key, model.id);
    }
    const nameKey = companyNameKey(model.companySlug, model.name, model.companyName);
    if (!nameKey.endsWith("::")) {
      const existing = byName.get(nameKey);
      if (existing !== undefined) union(existing, model.id);
      else byName.set(nameKey, model.id);
    }
  }

  const groups = new Map<number, DuplicateCandidate[]>();
  for (const model of active) {
    const root = find(model.id);
    const list = groups.get(root) ?? [];
    list.push(model);
    groups.set(root, list);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
