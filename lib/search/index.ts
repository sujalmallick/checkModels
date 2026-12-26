import MiniSearch from "minisearch";

export interface SearchableModel {
  slug: string;
  name: string;
  apiId: string;
  companyName: string;
  companySlug: string;
  bestFor: string;
  family: string;
}

export interface SearchHit {
  slug: string;
  score: number;
}

export interface SearchProvider {
  search(query: string): SearchHit[];
}

export class MiniSearchProvider implements SearchProvider {
  private readonly index: MiniSearch<SearchableModel>;

  constructor(items: SearchableModel[]) {
    this.index = new MiniSearch<SearchableModel>({
      idField: "slug",
      fields: ["name", "apiId", "companyName", "bestFor", "family"],
      storeFields: ["slug"],
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { name: 3, companyName: 2, apiId: 2, bestFor: 1.5 },
      },
    });
    this.index.addAll(items);
  }

  search(query: string): SearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const strictHits = this.index.search(trimmed, { combineWith: "AND" });
    const results =
      strictHits.length > 0 ? strictHits : this.index.search(trimmed, { combineWith: "OR" });
    return results.map((res) => ({
      slug: String(res.id),
      score: res.score,
    }));
  }
}
