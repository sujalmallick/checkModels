export interface GlossaryTerm {
  id: string;
  term: string;
  short: string;
  detail: string;
}

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    id: "tokens",
    term: "Tokens",
    short: "About 0.75 of a word each (1,000 tokens is roughly 750 words).",
    detail:
      "AI models read and write in small pieces of text called tokens. One token is roughly three-quarters of an English word, or about four characters.",
  },
  {
    id: "context-window",
    term: "Context window",
    short: "How much text the model can read and remember at once.",
    detail:
      "Measured in tokens. A 1 million token context window can hold roughly 750,000 words (several long books or a large codebase) in a single conversation.",
  },
  {
    id: "input-vs-output-price",
    term: "Input vs output price",
    short: "Input is what you send to the model; output is what the model writes back.",
    detail:
      "Providers charge separately for the text you send in (input) and the reply the model generates (output). Output tokens usually cost 3x to 5x more than input tokens.",
  },
  {
    id: "price-per-1m-tokens",
    term: "Price per 1M tokens",
    short: "The cost in US dollars for every 1 million tokens processed.",
    detail:
      "Standard unit for comparing AI API pricing. $1 per 1 million tokens equals $0.001 per 1,000 tokens (roughly a 750-word page).",
  },
  {
    id: "blended-price",
    term: "Blended price",
    short: "A 3:1 weighted average: (3 x input price + 1 x output price) / 4.",
    detail:
      "Most real-world prompts send about three times as much text in as they get back. Blended price turns input and output prices into one number so models are easy to compare.",
  },
  {
    id: "intelligence-index",
    term: "Intelligence Index",
    short: "An overall capability score across reasoning, coding, math, and knowledge tests.",
    detail:
      "Published by Artificial Analysis. Higher scores mean stronger general capability. Models without an independent measurement show No score.",
  },
  {
    id: "open-weights",
    term: "Open weights",
    short: "Model files you can download and run on your own hardware or cloud.",
    detail:
      "Unlike API-only models that only run on the provider's servers, open-weights models publish their trained parameters under an open or custom license.",
  },
  {
    id: "frontier-model",
    term: "Frontier model",
    short: "A top-performing model at the leading edge of capability.",
    detail:
      "Used both for the strongest overall models from major AI labs and for models on the value frontier that beat every cheaper option.",
  },
  {
    id: "benchmark",
    term: "Benchmark",
    short: "A standardized test used to measure how well an AI model performs a task.",
    detail:
      "Examples include fixing real software bugs (SWE-bench Verified) or answering graduate-level science questions (GPQA Diamond).",
  },
  {
    id: "lab-vs-independent-score",
    term: "Lab-reported vs independent score",
    short: "Lab-reported scores come from the maker; independent scores come from third parties.",
    detail:
      "Independent evaluators run every model under the same rules so scores are directly comparable. Lab-reported numbers may use custom prompts or settings.",
  },
  {
    id: "value-frontier",
    term: "Value frontier",
    short: "The curve of models that give the highest score for their price.",
    detail:
      "If a model sits on the value frontier, no cheaper model scores higher than it on the Intelligence Index.",
  },
];

export const GLOSSARY_BY_ID = new Map(GLOSSARY_TERMS.map((t) => [t.id, t]));
