"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  getNextModelTabIndex,
  MODEL_DETAIL_TABS,
  resolveModelTabId,
  type ModelTabId,
} from "@/lib/model-tabs";

interface ModelDetailTabsProps {
  panels: Record<ModelTabId, ReactNode>;
}

export function ModelDetailTabs({ panels }: ModelDetailTabsProps) {
  const [activeTab, setActiveTab] = useState<ModelTabId>("overview");
  const tabRefs = useRef<Partial<Record<ModelTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const syncFromHash = () => {
      if (!window.location.hash) return;
      setActiveTab(resolveModelTabId(window.location.hash));
    };

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const selectTab = (tabId: ModelTabId) => {
    setActiveTab(tabId);
    if (typeof window !== "undefined") {
      const nextUrl =
        tabId === "overview"
          ? `${window.location.pathname}${window.location.search}`
          : `#${tabId}`;
      window.history.replaceState(null, "", nextUrl);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = getNextModelTabIndex(index, event.key, MODEL_DETAIL_TABS.length);
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = MODEL_DETAIL_TABS[nextIndex];
    if (!nextTab) return;
    selectTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label="Model detail sections"
        className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-[var(--line)] text-xs"
      >
        {MODEL_DETAIL_TABS.map((tab, index) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`panel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`touch-target-44 relative -mb-px inline-flex items-center whitespace-nowrap border-b-2 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                isActive
                  ? "border-[var(--ink)] font-medium text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {MODEL_DETAIL_TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <section
            key={tab.id}
            id={`panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`tab-${tab.id}`}
            hidden={!isActive}
            className={isActive ? "py-6 sm:py-8" : "hidden"}
          >
            {panels[tab.id]}
          </section>
        );
      })}
    </div>
  );
}
