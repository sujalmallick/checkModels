/**
 * Lightweight glossary lookup for inline tooltip hints (TermHint).
 * Keeps full prose, examples, and related links out of client view chunks.
 */
export const GLOSSARY_HINTS: Record<string, { term: string; short: string }> = {
  tokens: {
    term: "Tokens",
    short: "About 0.75 of a word each (1,000 tokens is roughly 750 words).",
  },
  "input-vs-output-price": {
    term: "Input vs output price",
    short: "Input is what you send; output is what the model writes back.",
  },
  "price-per-1m-tokens": {
    term: "Price per 1M tokens",
    short: "The cost in US dollars for every 1 million tokens processed.",
  },
  "blended-price": {
    term: "Blended price (3:1)",
    short: "Weighted average: (3 × input price + 1 × output price) / 4.",
  },
  "prompt-caching": {
    term: "Prompt / Context caching",
    short: "Discounted billing when you resend the same prompt prefix repeatedly.",
  },
  "reasoning-tokens": {
    term: "Hidden reasoning tokens",
    short: "Internal 'thinking' tokens billed as output even when hidden from view.",
  },
  "context-window": {
    term: "Context window",
    short: "How much text (input + output) the model can hold in one request.",
  },
  "max-output-tokens": {
    term: "Max output tokens",
    short: "The hard limit on how long a single model reply can be.",
  },
  "effective-context": {
    term: "Effective context (recall)",
    short: "How much of the advertised context window the model actually uses accurately.",
  },
  "tokens-per-second": {
    term: "Output speed (tok/s)",
    short: "How many tokens the model generates per second once it starts.",
  },
  ttft: {
    term: "Time to first token (TTFT)",
    short: "How long you wait before the very first word starts appearing.",
  },
  "rate-limits": {
    term: "Rate limits (RPM / TPM)",
    short: "Caps on requests per minute (RPM) and tokens per minute (TPM).",
  },
  "open-weights": {
    term: "Open weights",
    short: "Trained model files you can download and self-host on your own GPU.",
  },
  parameters: {
    term: "Parameters (7B, 70B, 671B)",
    short: "The learned numerical weights inside a model—measured in billions (B).",
  },
  moe: {
    term: "Mixture of Experts (MoE)",
    short: "A large model where only a small slice of parameters activates per token.",
  },
  quantization: {
    term: "4-bit quantization & VRAM",
    short: "Compressing model numbers so big open-weights models fit in smaller GPUs.",
  },
  "reasoning-model": {
    term: "Reasoning / Thinking model",
    short: "A model that generates step-by-step thought tokens before replying.",
  },
  multimodal: {
    term: "Multimodal / Vision",
    short: "Accepts images, screenshots, audio, PDFs, or video alongside plain text.",
  },
  "model-license": {
    term: "Open-weights license",
    short: "Legal rules controlling commercial use, modification, and redistribution.",
  },
  "deprecation-sunset": {
    term: "Deprecation & sunset date",
    short: "Advance notice that an API model ID will stop accepting requests.",
  },
  "system-prompt": {
    term: "System prompt",
    short: "High-priority instructions setting the model's role, tone, and rules.",
  },
  temperature: {
    term: "Temperature & top-p",
    short: "Controls how predictable vs creative the model's word choices are.",
  },
  "function-calling": {
    term: "Tool / Function calling",
    short: "Lets the model request real functions in your code (APIs, DB, search).",
  },
  "structured-outputs": {
    term: "Structured outputs (JSON mode)",
    short: "Forces the model reply to follow a strict JSON or typed schema.",
  },
  rag: {
    term: "RAG (Retrieval-Augmented Generation)",
    short: "Fetch relevant docs first, then paste them into the prompt for answers.",
  },
  embeddings: {
    term: "Embeddings & vector search",
    short: "Numeric vectors representing the meaning of text for similarity search.",
  },
  hallucination: {
    term: "Hallucination & grounding",
    short: "When a model states false facts, fake APIs, or invented citations confidently.",
  },
  "intelligence-index": {
    term: "Intelligence Index",
    short: "Composite score across coding, math, science, and reasoning evaluations.",
  },
  "intelligence-per-dollar": {
    term: "Intelligence per dollar",
    short: "How much benchmark capability you get relative to blended API price.",
  },
  benchmark: {
    term: "Benchmark",
    short: "A standardized test measuring how accurately a model handles a real task.",
  },
  "lab-vs-independent-score": {
    term: "Lab-reported vs independent score",
    short: "Maker-published numbers vs third-party evaluations under identical rules.",
  },
  "benchmark-saturation": {
    term: "Saturation & contamination",
    short: "Why older or leaked benchmarks stop separating strong models from great ones.",
  },
  "frontier-model": {
    term: "Frontier model",
    short: "A flagship model at the leading edge of capability.",
  },
  "value-frontier": {
    term: "Value frontier",
    short: "The efficiency curve of models giving the highest score at each price tier.",
  },
};
