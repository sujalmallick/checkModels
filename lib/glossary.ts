export type GlossaryCategory = "pricing" | "specs" | "access" | "building" | "benchmarks";

export interface GlossaryCategoryMeta {
  id: GlossaryCategory;
  title: string;
  subtitle: string;
}

export interface GlossaryTerm {
  id: string;
  category: GlossaryCategory;
  term: string;
  short: string;
  detail: string;
  example: string;
  related?: readonly string[];
}

export const GLOSSARY_CATEGORIES: GlossaryCategoryMeta[] = [
  {
    id: "pricing",
    title: "Pricing & Costs",
    subtitle: "How AI APIs bill you for reading prompts, caching, and generating replies.",
  },
  {
    id: "specs",
    title: "Size & Speed",
    subtitle: "How much text fits in one request, how fast replies stream, and API limits.",
  },
  {
    id: "access",
    title: "Models, Weights & Access",
    subtitle: "Cloud APIs, local open weights, parameters, licenses, and lifecycle dates.",
  },
  {
    id: "building",
    title: "Building with APIs",
    subtitle: "Everyday controls and patterns developers use to make models reliable.",
  },
  {
    id: "benchmarks",
    title: "Benchmarks & Ranking",
    subtitle: "How tests measure capability against cost—and what scores can hide.",
  },
];

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  // ── Pricing & Costs (6) ──────────────────────────────────────────────
  {
    id: "tokens",
    category: "pricing",
    term: "Tokens",
    short: "About 0.75 of a word each (1,000 tokens is roughly 750 words).",
    detail:
      "AI models read and write in small text chunks called tokens—usually a word, part of a word, punctuation, or code symbol. Non-English scripts and dense code often use more tokens per word.",
    example: '"How does async/await work?" ≈ 7 tokens. One A4 page of English text ≈ 500 tokens.',
    related: ["price-per-1m-tokens", "context-window"],
  },
  {
    id: "input-vs-output-price",
    category: "pricing",
    term: "Input vs output price",
    short: "Input is what you send; output is what the model writes back.",
    detail:
      "Providers bill separately for prompt tokens (input) and generated reply tokens (output). Output usually costs 3x to 5x more because generating each token sequentially takes extra compute.",
    example:
      "At $2 / $10 per 1M: sending 500K input tokens costs $1.00; receiving 100K output tokens costs $1.00.",
    related: ["blended-price", "reasoning-tokens"],
  },
  {
    id: "price-per-1m-tokens",
    category: "pricing",
    term: "Price per 1M tokens",
    short: "The cost in US dollars for every 1 million tokens processed.",
    detail:
      "Standard unit for comparing AI API pricing across labs. Divide the $/1M rate by 1,000 to get the cost per 1,000 tokens (roughly 750 words).",
    example: "$0.50 per 1M tokens = $0.0005 per 1,000 tokens—less than a tenth of a cent per page.",
    related: ["tokens", "blended-price"],
  },
  {
    id: "blended-price",
    category: "pricing",
    term: "Blended price (3:1)",
    short: "Weighted average: (3 × input price + 1 × output price) / 4.",
    detail:
      "Typical coding, chat, and RAG apps send roughly 3x more input text than output text. Blended price turns both rates into one comparable number for sorting.",
    example: "Model priced at $2 in / $10 out → (3 × 2 + 10) / 4 = $4.00 blended per 1M tokens.",
    related: ["input-vs-output-price", "intelligence-per-dollar"],
  },
  {
    id: "prompt-caching",
    category: "pricing",
    term: "Prompt / Context caching",
    short: "Discounted billing when you resend the same prompt prefix repeatedly.",
    detail:
      "If every request starts with the same system prompt, codebase, or docs, providers cache the computed prefix and charge far less (often 50%–90% cheaper) on cache hits.",
    example:
      "Sending a 50K-token repo guide across 100 turns pays full price once, then cheap cache-read rates for the next 99 turns.",
    related: ["system-prompt", "input-vs-output-price"],
  },
  {
    id: "reasoning-tokens",
    category: "pricing",
    term: "Hidden reasoning tokens",
    short: "Internal 'thinking' tokens billed as output even when hidden from view.",
    detail:
      "Reasoning models work through problems step by step before writing the final reply. Those internal tokens count toward both your output bill and your max-output limit.",
    example:
      "A 200-token final answer that used 2,800 thinking tokens is billed as 3,000 output tokens.",
    related: ["reasoning-model", "max-output-tokens"],
  },

  // ── Size & Speed (6) ─────────────────────────────────────────────────
  {
    id: "context-window",
    category: "specs",
    term: "Context window",
    short: "How much text (input + output) the model can hold in one request.",
    detail:
      "Measured in tokens. Anything beyond the window gets cut off or dropped. Larger windows let you paste whole codebases, logs, or PDFs without manual chunking.",
    example: "128K tokens ≈ a 300-page book; 1M tokens ≈ ~750,000 words (~10 medium codebases).",
    related: ["effective-context", "max-output-tokens"],
  },
  {
    id: "max-output-tokens",
    category: "specs",
    term: "Max output tokens",
    short: "The hard limit on how long a single model reply can be.",
    detail:
      "Separate from the context window. Even a 1M-context model might stop after 16K, 64K, or 128K generated tokens in one call—important for full-file code generation or reasoning traces.",
    example:
      "If max output is 8K tokens, asking for a 12K-token JSON export will truncate mid-object.",
    related: ["context-window", "reasoning-tokens"],
  },
  {
    id: "effective-context",
    category: "specs",
    term: "Effective context (recall)",
    short: "How much of the advertised context window the model actually uses accurately.",
    detail:
      "Just because a model accepts 1M tokens does not mean it remembers a tiny detail buried in the middle. Accuracy often dips as prompts grow—tests like Needle-in-a-Haystack measure this.",
    example:
      "A model may accept 200K tokens cleanly but perform best when you retrieve only the 20K most relevant tokens via RAG.",
    related: ["context-window", "rag"],
  },
  {
    id: "tokens-per-second",
    category: "specs",
    term: "Output speed (tok/s)",
    short: "How many tokens the model generates per second once it starts.",
    detail:
      "Higher tok/s means answers stream faster in chat UIs and batch pipelines finish sooner. Humans read ~5–8 tok/s, while fast models stream at 80–200+ tok/s.",
    example: "At 100 tok/s, a 500-token function explanation finishes streaming in ~5 seconds.",
    related: ["ttft", "rate-limits"],
  },
  {
    id: "ttft",
    category: "specs",
    term: "Time to first token (TTFT)",
    short: "How long you wait before the very first word starts appearing.",
    detail:
      "Think of it as initial lag. Low TTFT (< 0.5s) makes live voice and autocomplete feel instant; reasoning models often spend 2–15s thinking before emitting the first visible word.",
    example:
      "TTFT 0.35s feels snappy in chat; TTFT 8s means the model spent ~8s reasoning internally first.",
    related: ["tokens-per-second", "reasoning-model"],
  },
  {
    id: "rate-limits",
    category: "specs",
    term: "Rate limits (RPM / TPM)",
    short: "Caps on requests per minute (RPM) and tokens per minute (TPM).",
    detail:
      "API providers enforce quotas to prevent overload. Hitting a limit returns HTTP 429; production apps handle this with exponential backoff, queues, or higher usage tiers.",
    example:
      "At 60 RPM and 100K TPM, sending two 60K-token prompts in one minute triggers a 429 even though RPM looks fine.",
    related: ["tokens-per-second", "prompt-caching"],
  },

  // ── Models, Weights & Access (8) ─────────────────────────────────────
  {
    id: "open-weights",
    category: "access",
    term: "Open weights",
    short: "Trained model files you can download and self-host on your own GPU.",
    detail:
      "Unlike API-only models locked behind a vendor cloud, open-weights models let you run locally (Ollama, vLLM, llama.cpp) for data privacy, offline use, or fixed hardware costs.",
    example:
      "Qwen, Llama, and DeepSeek release open weights; Claude and proprietary GPT models run via API only.",
    related: ["model-license", "quantization"],
  },
  {
    id: "parameters",
    category: "access",
    term: "Parameters (7B, 70B, 671B)",
    short: "The learned numerical weights inside a model—measured in billions (B).",
    detail:
      "More parameters usually mean broader knowledge and stronger reasoning, but also higher memory needs and slower inference unless the architecture only activates a subset per token.",
    example:
      "A 7B model fits easily on most laptops; a dense 70B model needs heavy server GPUs (or aggressive quantization).",
    related: ["moe", "quantization"],
  },
  {
    id: "moe",
    category: "access",
    term: "Mixture of Experts (MoE)",
    short: "A large model where only a small slice of parameters activates per token.",
    detail:
      "MoE splits the network into specialized 'experts' plus a router. You still need memory for all total parameters when self-hosting, but compute cost and speed follow the much smaller active count.",
    example:
      "A 671B total / 37B active MoE model holds huge knowledge while running at roughly the speed of a 37B model.",
    related: ["parameters", "open-weights"],
  },
  {
    id: "quantization",
    category: "access",
    term: "4-bit quantization & VRAM",
    short: "Compressing model numbers so big open-weights models fit in smaller GPUs.",
    detail:
      "Each 1B parameters in 4-bit precision needs roughly 0.5 GB of GPU/unified memory plus ~2 GB runtime overhead. Slight quality trade-offs vary by model and quantization method (GGUF, AWQ, FP8).",
    example:
      "A 32B open-weights model at 4-bit needs ~18 GB VRAM—fitting comfortably on a 24 GB GPU or Mac.",
    related: ["parameters", "open-weights"],
  },
  {
    id: "reasoning-model",
    category: "access",
    term: "Reasoning / Thinking model",
    short: "A model that generates step-by-step thought tokens before replying.",
    detail:
      "Excels at multi-file debugging, math, logic, and planning, but uses extra output tokens (higher bill and slower TTFT) compared to standard fast chat models.",
    example:
      "Ask it to refactor an auth bug: it checks edge cases internally first instead of guessing the first answer.",
    related: ["reasoning-tokens", "ttft"],
  },
  {
    id: "multimodal",
    category: "access",
    term: "Multimodal / Vision",
    short: "Accepts images, screenshots, audio, PDFs, or video alongside plain text.",
    detail:
      "Lets your app read UI screenshots, charts, receipts, diagrams, or voice notes directly without building a separate OCR or transcription pipeline.",
    example:
      'Searching "vision under $2" on checkModels filters for models with image inputs at low output cost.',
    related: ["tokens", "structured-outputs"],
  },
  {
    id: "model-license",
    category: "access",
    term: "Open-weights license",
    short: "Legal rules controlling commercial use, modification, and redistribution.",
    detail:
      "'Open weights' does not always mean unrestricted. Apache 2.0 and MIT allow broad commercial use; custom community licenses may cap monthly active users or restrict competing hosted APIs.",
    example:
      "Check license terms before embedding an open-weights model inside a paid SaaS product or redistributing fine-tunes.",
    related: ["open-weights"],
  },
  {
    id: "deprecation-sunset",
    category: "access",
    term: "Deprecation & sunset date",
    short: "Advance notice that an API model ID will stop accepting requests.",
    detail:
      "Labs periodically retire older model snapshots and replace them with newer versions. Tracking sunset dates prevents sudden production outages when an endpoint is turned off.",
    example:
      "checkModels surfaces deprecation and sunset notices reported via OpenRouter expiration_date metadata on /changelog and model detail pages when available.",
    related: ["frontier-model"],
  },

  // ── Building with APIs (7) ───────────────────────────────────────────
  {
    id: "system-prompt",
    category: "building",
    term: "System prompt",
    short: "High-priority instructions setting the model's role, tone, and rules.",
    detail:
      "Sent alongside user messages to guide behavior consistently—such as formatting rules, coding conventions, or refusal boundaries. Great candidate for prompt caching because it rarely changes.",
    example:
      '"Reply with valid JSON matching this schema. Never invent prices that are not in the provided context."',
    related: ["prompt-caching", "structured-outputs"],
  },
  {
    id: "temperature",
    category: "building",
    term: "Temperature & top-p",
    short: "Controls how predictable vs creative the model's word choices are.",
    detail:
      "Low temperature (0–0.2) favors consistent, repeatable answers for code, extraction, and classification. Higher temperature (0.7–1.0) adds variety for brainstorming or copywriting. Some reasoning models fix temperature internally.",
    example:
      "Use temperature 0 for invoice parsing; use 0.7–0.8 when drafting 5 distinct marketing taglines.",
    related: ["structured-outputs", "hallucination"],
  },
  {
    id: "function-calling",
    category: "building",
    term: "Tool / Function calling",
    short: "Lets the model request real functions in your code (APIs, DB, search).",
    detail:
      "You declare tool names and JSON parameter schemas; the model decides when to call a tool and returns structured arguments. Your app executes the code and sends the result back.",
    example:
      'User asks "What is the weather in Tokyo?" → model emits get_weather({ city: "Tokyo" }) → your app fetches live data.',
    related: ["structured-outputs", "rag"],
  },
  {
    id: "structured-outputs",
    category: "building",
    term: "Structured outputs (JSON mode)",
    short: "Forces the model reply to follow a strict JSON or typed schema.",
    detail:
      "Prevents broken JSON, extra conversational filler, or missing keys when downstream code parses the response directly. Ideal for extraction, forms, and agent workflows.",
    example:
      "Define { sentiment: 'pos' | 'neg', confidence: number } so JSON.parse() never crashes on markdown fences.",
    related: ["function-calling", "temperature"],
  },
  {
    id: "rag",
    category: "building",
    term: "RAG (Retrieval-Augmented Generation)",
    short: "Fetch relevant docs first, then paste them into the prompt for answers.",
    detail:
      "Instead of hoping a model memorized your private or up-to-date data, RAG searches your database or docs at query time and gives the model exact snippets to cite—reducing hallucinations and token cost.",
    example:
      "Support bot searches your help center for the top 4 matching articles before answering a billing question.",
    related: ["embeddings", "hallucination"],
  },
  {
    id: "embeddings",
    category: "building",
    term: "Embeddings & vector search",
    short: "Numeric vectors representing the meaning of text for similarity search.",
    detail:
      "Unlike exact keyword matching, embeddings place sentences with similar meaning close together in vector space. Usually generated by dedicated, ultra-cheap embedding models to power RAG and clustering.",
    example:
      '"How do I cancel?" matches a help doc titled "Ending your subscription" even with zero shared words.',
    related: ["rag", "tokens"],
  },
  {
    id: "hallucination",
    category: "building",
    term: "Hallucination & grounding",
    short: "When a model states false facts, fake APIs, or invented citations confidently.",
    detail:
      "Models predict plausible next tokens rather than looking up truth. Grounding answers in retrieved sources (RAG), requiring exact quotes, and lowering temperature sharply reduce error rates.",
    example:
      "Asking for an unverified package flag may invent a realistic-sounding option—always verify against docs or tool output.",
    related: ["rag", "temperature"],
  },

  // ── Benchmarks & Ranking (7) ─────────────────────────────────────────
  {
    id: "intelligence-index",
    category: "benchmarks",
    term: "Intelligence Index",
    short: "Composite score across coding, math, science, and reasoning evaluations.",
    detail:
      "Combines multiple standardized tests under one versioned scale so models can be plotted cleanly side by side. Models without a verified score are labeled No score rather than estimated.",
    example:
      "On Analytics, a model scoring 68 at $1/1M offers stronger value than a model scoring 62 at $10/1M.",
    related: ["intelligence-per-dollar", "value-frontier"],
  },
  {
    id: "intelligence-per-dollar",
    category: "benchmarks",
    term: "Intelligence per dollar",
    short: "How much benchmark capability you get relative to blended API price.",
    detail:
      "A high score alone does not tell you if a model makes sense for high-volume jobs. Plotting capability against cost reveals sweet-spot models that deliver most of flagship quality at a fraction of the bill.",
    example:
      "If Model B hits 95% of Model A's score at 1/5 the blended price, Model B wins for everyday traffic.",
    related: ["blended-price", "value-frontier"],
  },
  {
    id: "benchmark",
    category: "benchmarks",
    term: "Benchmark",
    short: "A standardized test measuring how accurately a model handles a real task.",
    detail:
      "For example, SWE-bench Verified tests real GitHub bug fixes with passing unit tests, while GPQA Diamond tests graduate-level science reasoning. Always pick benchmarks closest to your actual workload.",
    example:
      "SWE-bench 65% means the model solved 65 out of 100 real open-source repository issues autonomously.",
    related: ["lab-vs-independent-score", "benchmark-saturation"],
  },
  {
    id: "lab-vs-independent-score",
    category: "benchmarks",
    term: "Lab-reported vs independent score",
    short: "Maker-published numbers vs third-party evaluations under identical rules.",
    detail:
      "Lab numbers may use custom prompts, higher compute budgets, or best-of-N retries. Independent evaluators run every model through the exact same harness so rankings stay apples-to-apples.",
    example:
      "checkModels labels Lab-reported vs Independent separately on /benchmarks. When index version metadata is available, charts group scores by version; otherwise scores show without a verified version tag.",
    related: ["benchmark", "benchmark-saturation"],
  },
  {
    id: "benchmark-saturation",
    category: "benchmarks",
    term: "Saturation & contamination",
    short: "Why older or leaked benchmarks stop separating strong models from great ones.",
    detail:
      "When top models all score 95%+, tiny differences become noise (saturation). Contamination happens when test questions accidentally appear in training data, inflating scores without real skill gains.",
    example:
      "A 98% score on an older quiz may look impressive yet reveal little about how a model handles your messy codebase.",
    related: ["benchmark", "lab-vs-independent-score"],
  },
  {
    id: "frontier-model",
    category: "benchmarks",
    term: "Frontier model",
    short: "A flagship model at the leading edge of capability.",
    detail:
      "Typically the strongest release from a major lab—best for hard architecture, deep research, or ambiguous tasks, while smaller siblings handle fast, cheap bulk work.",
    example:
      "Route simple classification to a mini model ($0.10/1M) and escalate tricky PR reviews to a frontier model.",
    related: ["value-frontier", "deprecation-sunset"],
  },
  {
    id: "value-frontier",
    category: "benchmarks",
    term: "Value frontier",
    short: "The efficiency curve of models giving the highest score at each price tier.",
    detail:
      "If a model sits on the value frontier, no cheaper model scores higher than it on the same benchmark index. Models below and to the right are dominated on both price and score.",
    example:
      "Toggle 'Focus value frontier' in Analytics to fade dominated models and spotlight top price-to-skill picks.",
    related: ["intelligence-index", "intelligence-per-dollar"],
  },
];

export const GLOSSARY_BY_ID = new Map<string, GlossaryTerm>(GLOSSARY_TERMS.map((t) => [t.id, t]));

export const GLOSSARY_BY_CATEGORY = new Map<GlossaryCategory, GlossaryTerm[]>(
  GLOSSARY_CATEGORIES.map((cat) => [cat.id, GLOSSARY_TERMS.filter((t) => t.category === cat.id)]),
);

const GLOSSARY_CATEGORY_LABEL = new Map<GlossaryCategory, string>(
  GLOSSARY_CATEGORIES.map((cat) => [cat.id, cat.title]),
);

export function getGlossaryCategoryLabel(category: GlossaryCategory): string {
  return GLOSSARY_CATEGORY_LABEL.get(category) ?? category;
}

/**
 * Filters glossary terms by optional category and case-insensitive search query.
 */
export function filterGlossaryTerms(
  terms: readonly GlossaryTerm[],
  query: string,
  category: GlossaryCategory | "all",
): GlossaryTerm[] {
  const normalized = query.trim().toLowerCase();

  return terms.filter((item) => {
    if (category !== "all" && item.category !== category) {
      return false;
    }
    if (!normalized) {
      return true;
    }
    return (
      item.term.toLowerCase().includes(normalized) ||
      item.short.toLowerCase().includes(normalized) ||
      item.detail.toLowerCase().includes(normalized) ||
      item.example.toLowerCase().includes(normalized)
    );
  });
}
