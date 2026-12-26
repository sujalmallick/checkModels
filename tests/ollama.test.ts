import { describe, expect, it } from "vitest";
import { resolveOllamaEntry, resolveVllmEntry } from "@/lib/ollama";

describe("resolveOllamaEntry", () => {
  it("returns null for closed API-only models", () => {
    expect(
      resolveOllamaEntry({ slug: "claude-opus-5-5", name: "Claude Opus 5.5", openWeights: false }),
    ).toBeNull();
  });

  it("maps known open-weights models to verified Ollama library tags and URLs", () => {
    expect(
      resolveOllamaEntry({
        slug: "gemma-4-26b-a4b-it",
        name: "Gemma 4 26B A4B",
        openWeights: true,
      }),
    ).toEqual({
      tag: "gemma4",
      command: "ollama run gemma4",
      url: "https://ollama.com/library/gemma4",
      verified: true,
    });

    expect(
      resolveOllamaEntry({
        slug: "gpt-oss-120b",
        name: "GPT-OSS 120B",
        openWeights: true,
      }),
    ).toEqual({
      tag: "gpt-oss:120b",
      command: "ollama run gpt-oss:120b",
      url: "https://ollama.com/library/gpt-oss",
      verified: true,
    });

    expect(
      resolveOllamaEntry({
        slug: "nemotron-70b",
        name: "Nemotron 70B",
        openWeights: true,
      }),
    ).toEqual({
      tag: "nemotron",
      command: "ollama run nemotron",
      url: "https://ollama.com/library/nemotron",
      verified: true,
    });
  });

  it("falls back honestly to Ollama search for newer or unmapped Nemotron and open-weights models", () => {
    expect(
      resolveOllamaEntry({
        slug: "nemotron-3-5-super-vl",
        name: "Nemotron 3.5 Super VL",
        openWeights: true,
      }),
    ).toEqual({
      tag: null,
      command: null,
      url: "https://ollama.com/search?q=Nemotron%203.5%20Super%20VL",
      verified: false,
    });

    const res = resolveOllamaEntry({
      slug: "muse-spark-open",
      name: "Muse Spark Open",
      openWeights: true,
    });
    expect(res).toEqual({
      tag: null,
      command: null,
      url: "https://ollama.com/search?q=Muse%20Spark%20Open",
      verified: false,
    });
  });
});

describe("resolveVllmEntry", () => {
  it("returns null for closed API-only models", () => {
    expect(
      resolveVllmEntry({
        slug: "claude-opus-5-5",
        name: "Claude Opus 5.5",
        apiId: "anthropic/claude-opus-5.5",
        openWeights: false,
      }),
    ).toBeNull();
  });

  it("returns a single-quote-escaped vLLM serve template and Hugging Face search link", () => {
    const res = resolveVllmEntry({
      slug: "nemotron-3-5-super-vl",
      name: "Nemotron 3.5 Super VL",
      apiId: "nvidia/nemotron-3.5-super-vl",
      openWeights: true,
    });
    expect(res).toEqual({
      command:
        "# Verify the exact Hugging Face repo ID before serving\nvllm serve 'nvidia/nemotron-3.5-super-vl'",
      searchUrl: "https://huggingface.co/models?search=Nemotron%203.5%20Super%20VL",
    });

    const quoted = resolveVllmEntry({
      slug: "test-model",
      name: "Test",
      apiId: "org/model'test\r\nwhoami",
      openWeights: true,
    });
    expect(quoted?.command).toContain("'org/model'\\''testwhoami'");
    expect(quoted?.command).not.toContain("\r");
    expect(quoted?.command).not.toMatch(/test\n/);
  });
});
