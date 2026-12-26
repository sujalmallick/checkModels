export type CompanySlug = string;

export interface CompanyItem {
  slug: CompanySlug;
  name: string;
  website: string;
  blurb: string;
  guide: string;
  accentColor: string;
  surfaceBg: string;
  surfaceInk: string;
  sortOrder: number;
}

export interface BenchmarkScoreItem {
  benchmarkSlug: string;
  benchmarkName: string;
  publisher: string;
  kind: "independent" | "lab";
  valueText: string;
  valueNum: number | null;
  unit: string | null;
  measuredAt: string;
  sourceUrl: string;
  glossaryNote: string;
}

export interface ModelItem {
  slug: string;
  companySlug: CompanySlug;
  companyName: string;
  name: string;
  family: string;
  apiId: string | null;
  tier: string;
  modalitiesIn: string[];
  modalitiesOut: string[];
  contextTokens: number | null;
  maxOutputTokens: number | null;
  openWeights: boolean;
  license: string | null;
  parameterCountB: number | null;
  releasedAt: string;
  bestFor: string;
  description: string;
  inputPerMtok: number | null;
  outputPerMtok: number | null;
  cachedInputPerMtok: number | null;
  intelligenceIndex: number | null;
  intelligenceIndexName: string | null;
  intelligenceIndexDate: string | null;
  intelligenceIndexVersion?: string | null;
  intelligenceIndexVariant?: string | null;
  speedTokensPerSec?: number | null;
  ttftSeconds?: number | null;
  priceSourceUrl: string;
  priceSourcePublisher?: string | null;
  priceCheckedAt: string | null;
  lastCheckedAt?: string | null;
  priceVerifiedBy?: string | null;
  priceVerifiedAt?: string | null;
  providerDocsUrl: string;
  status?: string | null;
  cardBg: string;
  cardSpine: string;
  cardInk: string;
  baseTiltDeg: number;
  scores: BenchmarkScoreItem[];
}

export interface ModelPriceHistoryPoint {
  id: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  lastCheckedAt?: string | null;
  inputPerMtok: number | null;
  outputPerMtok: number | null;
  cachedInputPerMtok: number | null;
  blendedPerMtok: number | null;
  sourceUrl: string;
  sourcePublisher: string | null;
}

export interface UsePickerPreset {
  id: string;
  label: string;
  description: string;
  query: string;
}
