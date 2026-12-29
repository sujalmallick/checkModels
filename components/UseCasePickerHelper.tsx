"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import {
  explainModelPick,
  mapUseCaseSlugToTask,
  recommendModels,
  type PickerBudget,
  type PickerPrivacy,
  type PickerTask,
} from "@/lib/use-picker";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { resolveBestFor } from "@/lib/model-display";
import { CompanyLogo } from "@/components/CompanyLogo";
import { TermHint } from "@/components/TermHint";

interface UseCasePickerHelperProps {
  models: ModelItem[];
  initialUseCase: string;
}

const TASKS: Array<{ id: PickerTask; label: string }> = [
  { id: "coding", label: "Coding" },
  { id: "chat", label: "Chat" },
  { id: "long-docs", label: "Summarizing long docs" },
  { id: "cheap-bulk", label: "Cheap bulk jobs" },
];

const PRIVACY_OPTIONS: Array<{ id: PickerPrivacy; label: string; title?: string }> = [
  { id: "any", label: "Any" },
  {
    id: "api",
    label: "API-hosted",
    title: "Includes proprietary and API-hosted open-weights models",
  },
  { id: "open", label: "Open weights" },
];

const BUDGET_OPTIONS: Array<{ id: PickerBudget; label: string }> = [
  { id: "any", label: "Any budget" },
  { id: "under-1", label: "≤ $1 / 1M" },
  { id: "under-5", label: "≤ $5 / 1M" },
];

export function UseCasePickerHelper({ models, initialUseCase }: UseCasePickerHelperProps) {
  const [task, setTask] = useState<PickerTask>(() => mapUseCaseSlugToTask(initialUseCase));
  const [privacy, setPrivacy] = useState<PickerPrivacy>(() =>
    initialUseCase === "run-it-yourself" ? "open" : "any",
  );
  const [budget, setBudget] = useState<PickerBudget>(() =>
    initialUseCase === "cheapest-high-volume" ? "under-1" : "any",
  );

  const picks = useMemo(
    () => recommendModels(models, { task, privacy, budget }),
    [models, task, privacy, budget],
  );

  const compareHref =
    picks.length > 0
      ? `/compare?models=${picks.map((m) => encodeURIComponent(m.slug)).join(",")}`
      : "/compare";

  return (
    <section
      aria-labelledby="picker-helper-heading"
      className="mt-8 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
    >
      <div className="border-b border-[var(--line)] pb-4">
        <h2 id="picker-helper-heading" className="font-display text-lg font-semibold">
          Quick 3-question picker
        </h2>
        <p className="mt-0.5 text-xs text-[var(--mute)]">
          Scores all active text models using benchmark numbers, context window, and 3:1 blended
          token cost.
        </p>
      </div>

      {/* 3 modular controls */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
            1. Task
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Task">
            {TASKS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={task === opt.id}
                onClick={() => setTask(opt.id)}
                className={`touch-target-44 rounded-full border px-3 py-1 text-xs transition-colors ${
                  task === opt.id
                    ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
            2. Hosting / Weights
            <TermHint termId="open-weights" />
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Privacy">
            {PRIVACY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.title}
                aria-pressed={privacy === opt.id}
                onClick={() => setPrivacy(opt.id)}
                className={`touch-target-44 rounded-full border px-3 py-1 text-xs transition-colors ${
                  privacy === opt.id
                    ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
            3. Blended cost (3:1 in:out)
            <TermHint termId="input-vs-output-price" />
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Budget">
            {BUDGET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={budget === opt.id}
                onClick={() => setBudget(opt.id)}
                className={`touch-target-44 rounded-full border px-3 py-1 text-xs transition-colors ${
                  budget === opt.id
                    ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top 3 recommendations */}
      <div className="mt-5 border-t border-[var(--line)] pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-[var(--mute)]">
            Top {picks.length} matches from the full catalog
          </p>
          {picks.length > 0 && (
            <Link
              href={compareHref}
              className="touch-target-44 inline-flex items-center rounded-full bg-[var(--ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90"
            >
              Open in Compare &rarr;
            </Link>
          )}
        </div>

        {picks.length === 0 ? (
          <p className="text-xs text-[var(--mute)]">
            No models match this combination. Try relaxing Hosting or Budget.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {picks.map((m) => {
              const blended = computeBlendedPrice(m.inputPerMtok, m.outputPerMtok);
              return (
                <Link
                  key={m.slug}
                  href={`/m/${m.slug}`}
                  className="flex flex-col justify-between rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3.5 transition-colors hover:border-[var(--ink)]"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <CompanyLogo slug={m.companySlug} size={15} />
                      <span className="truncate font-display text-sm font-semibold">{m.name}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--mute)]">
                      {resolveBestFor(m)}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[var(--ink)]/85">
                      {explainModelPick(m, { task, privacy, budget })}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-2 font-mono text-[11px] text-[var(--mute)]">
                    <span>{formatTokens(m.contextTokens)}</span>
                    <span className="text-[var(--ink)]" title="Input / Output per 1M tokens">
                      {blended !== null
                        ? `${formatPrice(blended)} blend`
                        : `${formatPrice(m.inputPerMtok)} / ${formatPrice(m.outputPerMtok)}`}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
