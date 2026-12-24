"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ModelItem } from "@/lib/data/types";
import { buildApiSnippets } from "@/lib/calculator";

interface ApiCodeSnippetsProps {
  model: ModelItem;
  compact?: boolean;
}

type SnippetTabId = "curl" | "typescript" | "python" | "ollama";

export function ApiCodeSnippets({ model, compact = false }: ApiCodeSnippetsProps) {
  const [activeTab, setActiveTab] = useState<SnippetTabId>("curl");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const snippets = useMemo(() => buildApiSnippets(model), [model]);

  const tabs = useMemo(() => {
    const list: { id: SnippetTabId; label: string }[] = [
      { id: "curl", label: "cURL" },
      { id: "typescript", label: "TypeScript" },
      { id: "python", label: "Python" },
    ];
    if (snippets.ollama) {
      list.push({ id: "ollama", label: "Ollama" });
    }
    return list;
  }, [snippets.ollama]);

  const resolvedTab: SnippetTabId = activeTab === "ollama" && !snippets.ollama ? "curl" : activeTab;

  const activeCode =
    resolvedTab === "ollama" ? (snippets.ollama ?? snippets.curl) : snippets[resolvedTab];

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
        {tabs.map((tab) => {
          const isSelected = resolvedTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => handleTabChange(tab.id)}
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
      {hasMediaOutput && (
        <p className="mt-2.5 text-xs text-[var(--mute)]">
          Note: This model returns {model.modalitiesOut.join(" + ")} output — check provider docs
          for media output parameters.
        </p>
      )}
    </div>
  );
}
