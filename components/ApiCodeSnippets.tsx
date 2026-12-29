"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ModelItem } from "@/lib/data/types";
import { buildApiSnippets, type ApiProviderMode } from "@/lib/calculator";
import { useCopyToClipboard } from "@/lib/hooks/useCopyToClipboard";
import { resolveOllamaEntry, resolveVllmEntry } from "@/lib/ollama";

interface ApiCodeSnippetsProps {
  model: ModelItem;
  compact?: boolean;
}

type SnippetTabId = "curl" | "typescript" | "python" | "ollama" | "vllm";

export function ApiCodeSnippets({ model, compact = false }: ApiCodeSnippetsProps) {
  const [activeTab, setActiveTab] = useState<SnippetTabId>("curl");
  const [providerMode, setProviderMode] = useState<ApiProviderMode>("auto");
  const { copied, copy, reset } = useCopyToClipboard(1500);
  const tabRefs = useRef<Partial<Record<SnippetTabId, HTMLButtonElement | null>>>({});

  const snippets = useMemo(
    () => buildApiSnippets(model, { providerMode }),
    [model, providerMode],
  );
  const ollamaEntry = useMemo(() => resolveOllamaEntry(model), [model]);
  const vllmEntry = useMemo(() => resolveVllmEntry(model), [model]);

  const tabs = useMemo(() => {
    const list: { id: SnippetTabId; label: string }[] = [
      { id: "curl", label: "cURL" },
      { id: "typescript", label: "TypeScript" },
      { id: "python", label: "Python" },
    ];
    if (snippets.ollama) {
      list.push({ id: "ollama", label: "Ollama" });
    }
    if (vllmEntry) {
      list.push({ id: "vllm", label: "vLLM" });
    }
    return list;
  }, [snippets.ollama, vllmEntry]);

  const resolvedTab: SnippetTabId =
    (activeTab === "ollama" && !snippets.ollama) || (activeTab === "vllm" && !vllmEntry)
      ? "curl"
      : activeTab;

  const isLocalTab = resolvedTab === "ollama" || resolvedTab === "vllm";

  const activeCode =
    resolvedTab === "ollama"
      ? (ollamaEntry?.command ?? snippets.ollama ?? snippets.curl)
      : resolvedTab === "vllm"
        ? (vllmEntry?.command ?? snippets.curl)
        : snippets[resolvedTab];

  const handleCopy = () => {
    void copy(activeCode);
  };

  const handleTabChange = (tabId: SnippetTabId) => {
    setActiveTab(tabId);
    reset();
  };

  const handleProviderChange = (mode: "direct" | "openrouter") => {
    setProviderMode(mode);
    reset();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (tabs.length < 2) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    handleTabChange(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const Heading = compact ? "h3" : "h2";
  const hasMediaOutput =
    model.modalitiesOut.includes("image") || model.modalitiesOut.includes("video");

  return (
    <div
      className={`rounded-2xl border border-[var(--line)] bg-[var(--surface)] ${
        compact ? "p-4" : "p-5 sm:p-6"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Heading
            id={compact ? undefined : "api-snippets-heading"}
            className={`font-display font-semibold text-[var(--ink)] ${
              compact ? "text-base" : "text-xl"
            }`}
          >
            API snippets
          </Heading>
          <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--mute)]">
            {snippets.modelId}
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] shrink-0 rounded-full border border-[var(--line)] bg-[var(--paper)] px-4 py-2 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
        >
          {copied ? "Copied ✓" : "Copy snippet"}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Snippet language" className="flex flex-wrap gap-1.5">
          {tabs.map((tab, index) => {
            const isSelected = resolvedTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => handleTabChange(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`min-h-[44px] rounded-full border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                  compact ? "px-3 py-1.5" : "px-3.5 py-2"
                } ${
                  isSelected
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {!isLocalTab && (
          <div
            role="group"
            aria-label="API provider"
            className="inline-flex rounded-full border border-[var(--line)] bg-[var(--paper)] p-0.5 text-[11px]"
          >
            <button
              type="button"
              disabled={!snippets.hasDirectProvider}
              aria-pressed={snippets.provider === "direct"}
              title={
                snippets.hasDirectProvider
                  ? `Generate ${model.companyName} direct API code`
                  : `No first-party API endpoint configured for ${model.companyName}`
              }
              onClick={() => handleProviderChange("direct")}
              className={`min-h-[34px] rounded-full px-3 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                snippets.provider === "direct"
                  ? "bg-[var(--ink)] text-[var(--paper)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              Direct Provider
            </button>
            <button
              type="button"
              aria-pressed={snippets.provider === "openrouter"}
              onClick={() => handleProviderChange("openrouter")}
              className={`min-h-[34px] rounded-full px-3 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                snippets.provider === "openrouter"
                  ? "bg-[var(--ink)] text-[var(--paper)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              OpenRouter
            </button>
          </div>
        )}
      </div>

      <pre
        tabIndex={0}
        aria-label={`${tabs.find((t) => t.id === resolvedTab)?.label ?? "API"} code example`}
        className={`mt-3 overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--paper)] font-mono leading-relaxed text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
          compact ? "p-3 text-[11px]" : "p-4 text-xs"
        }`}
      >
        <code>{activeCode}</code>
      </pre>
      {resolvedTab === "ollama" && ollamaEntry && (
        <p className="mt-2.5 text-xs text-[var(--mute)]">
          {ollamaEntry.verified ? (
            <>
              Official Ollama library tag:{" "}
              <a
                href={ollamaEntry.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
              >
                {ollamaEntry.tag} ↗
              </a>
            </>
          ) : (
            <>
              No verified Ollama tag mapped yet —{" "}
              <a
                href={ollamaEntry.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
              >
                search Ollama Library ↗
              </a>
            </>
          )}
        </p>
      )}
      {resolvedTab === "vllm" && vllmEntry && (
        <p className="mt-2.5 text-xs text-[var(--mute)]">
          Check the exact Hugging Face repo ID before serving in production —{" "}
          <a
            href={vllmEntry.searchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
          >
            search Hugging Face ↗
          </a>
        </p>
      )}
      {hasMediaOutput && (
        <p className="mt-2.5 text-xs text-[var(--mute)]">
          Note: This model returns {model.modalitiesOut.join(" + ")} output — check provider docs
          for media output parameters.
        </p>
      )}
    </div>
  );
}
