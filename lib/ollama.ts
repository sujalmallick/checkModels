import type { ModelItem } from "@/lib/data/types";

export interface OllamaResolution {
  tag: string | null;
  command: string | null;
  url: string;
  verified: boolean;
}

const OLLAMA_TAG_RULES: Array<{ pattern: RegExp; tag: string; libraryName: string }> = [
  { pattern: /^gemma-4\b/i, tag: "gemma4", libraryName: "gemma4" },
  { pattern: /^gemma-3\b/i, tag: "gemma3", libraryName: "gemma3" },
  { pattern: /^gpt-oss-120b\b/i, tag: "gpt-oss:120b", libraryName: "gpt-oss" },
  { pattern: /^gpt-oss-20b\b/i, tag: "gpt-oss:20b", libraryName: "gpt-oss" },
  { pattern: /^gpt-oss\b/i, tag: "gpt-oss", libraryName: "gpt-oss" },
  { pattern: /^llama-4-maverick\b/i, tag: "llama4:maverick", libraryName: "llama4" },
  { pattern: /^llama-4-scout\b/i, tag: "llama4:scout", libraryName: "llama4" },
  { pattern: /^llama-4\b/i, tag: "llama4", libraryName: "llama4" },
  { pattern: /^llama-3-3-70b\b/i, tag: "llama3.3:70b", libraryName: "llama3.3" },
  { pattern: /^llama-3-1-405b\b/i, tag: "llama3.1:405b", libraryName: "llama3.1" },
  { pattern: /^llama-3-1-70b\b/i, tag: "llama3.1:70b", libraryName: "llama3.1" },
  { pattern: /^llama-3-1-8b\b/i, tag: "llama3.1:8b", libraryName: "llama3.1" },
  { pattern: /^deepseek-r1\b/i, tag: "deepseek-r1", libraryName: "deepseek-r1" },
  { pattern: /^deepseek-v3\b/i, tag: "deepseek-v3", libraryName: "deepseek-v3" },
  { pattern: /^qwen3\b/i, tag: "qwen3", libraryName: "qwen3" },
  { pattern: /^qwen-?2-5-coder-32b\b/i, tag: "qwen2.5-coder:32b", libraryName: "qwen2.5-coder" },
  { pattern: /^qwen-?2-5-coder\b/i, tag: "qwen2.5-coder", libraryName: "qwen2.5-coder" },
  { pattern: /^mistral-small\b/i, tag: "mistral-small", libraryName: "mistral-small" },
  { pattern: /^ministral-8b\b/i, tag: "ministral-3:8b", libraryName: "ministral-3" },
  { pattern: /^ministral-3b\b/i, tag: "ministral-3:3b", libraryName: "ministral-3" },
  { pattern: /^phi-4\b/i, tag: "phi4", libraryName: "phi4" },
  { pattern: /^command-a\b/i, tag: "command-a", libraryName: "command-a" },
  { pattern: /^command-r7b\b/i, tag: "command-r7b", libraryName: "command-r7b" },
  { pattern: /^nemotron(?:-70b)?$/i, tag: "nemotron", libraryName: "nemotron" },
];

export interface VllmResolution {
  command: string;
  searchUrl: string;
}

/**
 * Strips ASCII control characters (including CR/LF, DEL, and Unicode line separators)
 * from model identifiers before embedding them into shell or code snippets.
 */
export function sanitizeModelId(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F\u0085\u2028\u2029]/g, "").trim();
}

/**
 * Builds an honest self-hosting vLLM command template for open-weights models
 * plus a Hugging Face search link so users verify the exact repo ID before serving.
 */
export function resolveVllmEntry(
  model: Pick<ModelItem, "slug" | "name" | "apiId" | "openWeights">,
): VllmResolution | null {
  if (!model.openWeights) return null;

  const query = encodeURIComponent(model.name.trim() || model.slug);
  const rawId = sanitizeModelId(model.apiId ?? "") || sanitizeModelId(model.slug);
  const safeId = rawId.replace(/'/g, `'\\''`);

  return {
    command: `# Verify the exact Hugging Face repo ID before serving\nvllm serve '${safeId}'`,
    searchUrl: `https://huggingface.co/models?search=${query}`,
  };
}

/**
 * Resolves an open-weights model to a real Ollama library tag and link when known,
 * or falls back honestly to an Ollama library search link instead of guessing a tag.
 */
export function resolveOllamaEntry(
  model: Pick<ModelItem, "slug" | "name" | "openWeights">,
): OllamaResolution | null {
  if (!model.openWeights) return null;

  const slug = model.slug.trim().toLowerCase();
  for (const rule of OLLAMA_TAG_RULES) {
    if (rule.pattern.test(slug)) {
      return {
        tag: rule.tag,
        command: `ollama run ${rule.tag}`,
        url: `https://ollama.com/library/${rule.libraryName}`,
        verified: true,
      };
    }
  }

  const query = encodeURIComponent(model.name.trim() || slug);
  return {
    tag: null,
    command: null,
    url: `https://ollama.com/search?q=${query}`,
    verified: false,
  };
}
