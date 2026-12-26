export const LIVEBENCH_SOURCE_URL = "https://livebench.ai/";
export const LIVEBENCH_PUBLISHER = "LiveBench (Apache-2.0)";
export const LIVEBENCH_GITHUB_REPO = "LiveBench/livebench.github.io";
export const LIVEBENCH_FALLBACK_DATE = "2026_06_25";

export interface LiveBenchCategoryMeta {
  slug: string;
  label: string;
  upstreamKey: string;
  description: string;
}

export const LIVEBENCH_CATEGORY_MAP: LiveBenchCategoryMeta[] = [
  {
    slug: "livebench-overall",
    label: "Overall",
    upstreamKey: "__overall__",
    description: "Unweighted average across all published LiveBench categories for that model.",
  },
  {
    slug: "livebench-agentic-coding",
    label: "Agentic Coding",
    upstreamKey: "Agentic Coding",
    description: "Multi-step coding tasks across JavaScript, TypeScript, and Python.",
  },
  {
    slug: "livebench-coding",
    label: "Coding",
    upstreamKey: "Coding",
    description: "Contamination-free code generation and completion tasks.",
  },
  {
    slug: "livebench-design",
    label: "Design",
    upstreamKey: "Design",
    description: "UI/web design evaluation (auto-populated when published in upstream CSV).",
  },
  {
    slug: "livebench-reasoning",
    label: "Reasoning",
    upstreamKey: "Reasoning",
    description: "Spatial, logic, theory-of-mind, and constraint puzzles.",
  },
  {
    slug: "livebench-mathematics",
    label: "Math",
    upstreamKey: "Mathematics",
    description: "Competition math, olympiad proofs, and symbolic integration.",
  },
  {
    slug: "livebench-data-analysis",
    label: "Data Analysis",
    upstreamKey: "Data Analysis",
    description: "Table joining, reformatting, and sequential event reasoning.",
  },
  {
    slug: "livebench-language",
    label: "Language",
    upstreamKey: "Language",
    description: "Plot unscrambling, connections, and fine-grained error detection.",
  },
  {
    slug: "livebench-if",
    label: "Instruction Following",
    upstreamKey: "IF",
    description: "Verifiable paraphrasing, simplification, summarization, and format rules.",
  },
];
