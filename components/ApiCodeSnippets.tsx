"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ModelItem } from "@/lib/data/types";
import { buildApiSnippets } from "@/lib/calculator";
import { resolveOllamaEntry, resolveVllmEntry } from "@/lib/ollama";

interface ApiCodeSnippetsProps {
  model: ModelItem;
  compact?: boolean;
}

type SnippetTabId = "curl" | "typescript" | "python" | "ollama" | "vllm";

export function ApiCodeSnippets({ model, compact = false }: ApiCodeSnippetsProps) {
  const [activeTab, setActiveTab] = useState<SnippetTabId>("curl");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Partial<Record<SnippetTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const snippets = useMemo(() => buildApiSnippets(model), [model]);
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

  const activeCode =
    resolvedTab === "ollama"
      ? (ollamaEntry?.command ?? snippets.ollama ?? snippets.curl)
      : resolvedTab === "vllm"
        ? (vllmEntry?.command ?? snippets.curl)
        : snippets[resolvedTab];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleTabChange = (tabId: SnippetTabId) => {
    setActiveTab(tabId);
    setCopied(false);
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

      <div role="tablist" aria-label="Snippet language" className="mt-3 flex flex-wrap gap-1.5">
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
