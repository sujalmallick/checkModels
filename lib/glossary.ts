export type GlossaryCategory = "pricing" | "specs" | "access" | "benchmarks";

export interface GlossaryTerm {
  id: string;
  category: GlossaryCategory;
  term: string;
  short: string;
  detail: string;
  example: string;
}

export const GLOSSARY_CATEGORIES: Array<{
  id: GlossaryCategory;
  title: string;
  subtitle: string;
}> = [
  {
    id: "pricing",
    title: "Pricing & Costs",
    subtitle: "How AI APIs bill you for reading prompts and generating replies.",
  },
  {
    id: "specs",
    title: "Size & Speed",
    subtitle: "How much text a model fits at once and how fast replies stream.",
  },
  {
    id: "access",
    title: "Model Types & Access",
    subtitle: "Cloud APIs, local open weights, reasoning, and multimodal inputs.",
  },
  {
    id: "benchmarks",
    title: "Benchmarks & Ranking",
    subtitle: "How independent tests measure capability against cost.",
  },
];

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    id: "tokens",
    category: "pricing",
    term: "Tokens",
    short: "About 0.75 of a word each (1,000 tokens is roughly 750 words).",
    detail:
      "AI models read and write in small text chunks called tokens—usually a word, part of a word, or punctuation.",
    example: '"How does async/await work?" = 7 tokens. One A4 page of text ≈ 500 tokens.',
  },
  {
    id: "input-vs-output-price",
    category: "pricing",
    term: "Input vs output price",
    short: "Input is what you send; output is what the model writes back.",
    detail:
      "Providers bill separately for prompt tokens (input) and generated reply tokens (output). Output usually costs 3x to 5x more because generating each token takes extra compute.",
    example:
      "At $2 / $10 per 1M: sending 500K input tokens costs $1.00; getting 100K output tokens costs $1.00.",
  },
  {
    id: "price-per-1m-tokens",
    category: "pricing",
    term: "Price per 1M tokens",
    short: "The cost in US dollars for every 1 million tokens processed.",
    detail:
      "Standard unit for comparing AI API pricing. Dividing the $/1M rate by 1,000 gives the cost per 1,000 tokens.",
    example:
      "$0.50 per 1M tokens = $0.0005 per 1,000 tokens (less than a tenth of a cent per page).",
  },
  {
    id: "blended-price",
    category: "pricing",
    term: "Blended price (3:1)",
    short: "Weighted average: (3 x input price + 1 x output price) / 4.",
    detail:
      "Typical coding and RAG apps send roughly 3x more input text than output text. Blended price turns both rates into a single number for easy sorting.",
    example: "Model priced at $2 in / $10 out → (3 × 2 + 10) / 4 = $4.00 blended per 1M tokens.",
  },
  {
    id: "context-window",
    category: "specs",
    term: "Context window",
    short: "How much text (input + output) the model can hold in one request.",
    detail:
      "Measured in tokens. Anything beyond the window gets cut off or dropped. Larger windows let you paste whole codebases or PDFs without chunking.",
    example: "128K tokens ≈ a 300-page book; 1M tokens ≈ ~750,000 words (~10 medium codebases).",
  },
  {
    id: "tokens-per-second",
    category: "specs",
    term: "Output speed (tok/s)",
    short: "How many tokens the model generates per second once it starts.",
    detail:
      "Higher tok/s means answers stream faster in chat UIs and batch pipelines finish sooner. Humans read ~5–8 tok/s, while fast models stream at 80–200+ tok/s.",
    example: "At 100 tok/s, a 500-token function explanation finishes streaming in ~5 seconds.",
  },
  {
    id: "ttft",
    category: "specs",
    term: "Time to first token (TTFT)",
    short: "How long you wait before the very first word starts appearing.",
    detail:
      "Think of it as initial lag. Low TTFT (< 0.5s) makes live voice and autocomplete feel instant; reasoning models often take 2–15s to think first.",
    example:
      "TTFT 0.35s feels snappy in chat; TTFT 8s means the model spent ~8s reasoning internally first.",
  },
  {
    id: "open-weights",
    category: "access",
    term: "Open weights",
    short: "Trained model files you can download and self-host on your own GPU.",
    detail:
      "Unlike API-only models locked behind a vendor cloud, open-weights models let you run locally (Ollama, vLLM) for privacy or fixed hardware costs.",
    example: "Qwen, Llama, and DeepSeek release open weights; Claude and GPT-6 run via API only.",
  },
  {
    id: "reasoning-model",
    category: "access",
    term: "Reasoning / Thinking model",
    short: "A model that generates hidden step-by-step thought tokens before replying.",
    detail:
      "Excels at multi-file debugging, math, and planning, but uses extra output tokens (higher bill & slower start) compared to fast chat models.",
    example:
      "Ask it to refactor an auth bug: it plans edge cases internally first instead of guessing the first answer.",
  },
  {
    id: "multimodal",
    category: "access",
    term: "Multimodal / Vision",
    short: "Accepts images, screenshots, audio, or video alongside plain text.",
    detail:
      "Useful when your app reads UI screenshots, PDF charts, receipts, or voice notes directly without a separate OCR pipeline.",
    example:
      'Searching "vision under $2" filters for models that accept image inputs at low output cost.',
  },
  {
    id: "quantization",
    category: "access",
    term: "4-bit quantization & VRAM",
    short: "Compressing model numbers so big open-weights models fit in smaller GPUs.",
    detail:
      "Each 1B parameters in 4-bit precision needs roughly 0.5 GB of GPU/unified memory plus ~2 GB runtime overhead.",
    example:
      "A 32B open-weights model at 4-bit needs ~18 GB VRAM—fitting comfortably on a 24 GB GPU or Mac.",
  },
  {
    id: "intelligence-index",
    category: "benchmarks",
    term: "Intelligence Index",
    short: "Artificial Analysis composite score across coding, math, and reasoning tests.",
    detail:
      "Combines standardized evaluations under one versioned scale so models can be plotted cleanly. Models without a score show No score.",
    example:
      "On Analytics, a model at Intelligence 68 costing $1/1M beats a model at 62 costing $10/1M.",
  },
  {
    id: "benchmark",
    category: "benchmarks",
    term: "Benchmark",
    short: "A standardized test measuring how accurately a model handles a real task.",
    detail:
      "For example, SWE-bench Verified tests real GitHub bug fixes, while GPQA Diamond tests graduate science reasoning.",
    example:
      "SWE-bench 65% means the model solved 65 out of 100 real open-source repo issues autonomously.",
  },
  {
    id: "lab-vs-independent-score",
    category: "benchmarks",
    term: "Lab-reported vs independent score",
    short: "Maker-published numbers vs third-party evaluations under identical rules.",
    detail:
      "Lab numbers may use custom prompts or best-of-N retries. Independent evaluators run all models through the exact same harness.",
    example:
      "checkModels separates Lab vs Independent pills on /benchmarks and never mixes index versions.",
  },
  {
    id: "frontier-model",
    category: "benchmarks",
    term: "Frontier model",
    short: "A flagship model at the leading edge of capability.",
    detail:
      "Typically the strongest release from a major lab—best for hard architecture or ambiguous tasks, while smaller siblings handle cheap bulk tasks.",
    example:
      "Route simple classification to a mini model ($0.10/1M) and escalate hard PR reviews to a frontier model.",
  },
  {
    id: "value-frontier",
    category: "benchmarks",
    term: "Value frontier",
    short: "The efficiency curve of models giving the highest score at each price tier.",
    detail:
      "If a model sits on the value frontier, no cheaper model scores higher than it on the Intelligence Index.",
    example:
      "Toggle 'Focus value frontier' in Analytics to fade dominated models and inspect top price-to-skill picks.",
  },
];

export const GLOSSARY_BY_ID = new Map(GLOSSARY_TERMS.map((t) => [t.id, t]));
