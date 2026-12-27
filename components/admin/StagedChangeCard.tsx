import Link from "next/link";
import { StagedRowDiff } from "@/components/admin/StagedRowDiff";
import type { LiveModelSnapshot } from "@/lib/db/staging-review";

export interface StagedCardRow {
  id: number;
  entity: string;
  entityId: number | null;
  state: "pending" | "approved" | "rejected";
  confidence: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
  live?: LiveModelSnapshot | null;
  isNoChange?: boolean;
}

const KIND_OPTIONS = ["chat", "reasoning", "safety", "image", "voice", "search"] as const;

interface StagedChangeCardProps {
  row: StagedCardRow;
  selected: boolean;
  isBusy: boolean;
  kind: string;
  tier: string;
  onToggleSelect: (id: number) => void;
  onKindChange: (id: number, kind: string) => void;
  onTierChange: (id: number, tier: string) => void;
  onAction: (row: StagedCardRow, action: "approve" | "reject") => void;
}

function sanitizeExternalHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function StagedChangeCard({
  row,
  selected,
  isBusy,
  kind,
  tier,
  onToggleSelect,
  onKindChange,
  onTierChange,
  onAction,
}: StagedChangeCardProps) {
  const p = row.payload ?? {};
  const slug = String(p.slug ?? "—");
  const name = String(p.name ?? slug);
  const publisher = String(p.sourcePublisher ?? "Unknown");
  const sourceUrl = sanitizeExternalHref(p.sourceUrl);
  const isAa = publisher.toLowerCase().includes("artificial analysis") || Boolean(p.aaScores);
  const hasPolicyNote = typeof p.policyNote === "string" && p.policyNote.trim().length > 0;

  return (
    <article className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
      {/* Minimal header row: checkbox + name on left, actions on right */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          {row.state === "pending" && (
            <input
              type="checkbox"
              aria-label={`Select ${name}`}
              checked={selected}
              onChange={() => onToggleSelect(row.id)}
              className="mt-1.5 h-3.5 w-3.5 accent-[var(--ink)]"
            />
          )}

          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-[var(--ink)]">
              {name}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--mute)]">
              <span className={row.live ? "text-emerald-300" : "text-sky-300"}>
                {row.live
                  ? row.live.status === "legacy"
                    ? "On site (legacy)"
                    : "Update"
                  : "New model"}
              </span>
              <span className="capitalize">{row.entity}</span>
              {row.isNoChange && <span className="text-amber-300">No change</span>}
              {sourceUrl ? (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-[var(--ink)]"
                >
                  {publisher}
                </a>
              ) : (
                <span>{publisher}</span>
              )}
              {row.live && (
                <Link
                  href={`/m/${row.live.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
                >
                  View on site ↗
                </Link>
              )}
            </div>
          </div>
        </div>

        {row.state === "pending" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {row.entity === "model" && (
              <>
                <select
                  aria-label={`Kind for ${name}`}
                  value={kind}
                  onChange={(e) => onKindChange(row.id, e.target.value)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 text-[var(--ink)]"
                >
                  <option value="">Kind</option>
                  {KIND_OPTIONS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label={`Tier for ${name}`}
                  placeholder="Tier"
                  value={tier}
                  onChange={(e) => onTierChange(row.id, e.target.value)}
                  className="w-24 rounded-lg border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 text-[var(--ink)] placeholder:text-[var(--mute)]"
                />
              </>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onAction(row, "approve")}
              className="rounded-lg bg-[var(--ink)] px-3.5 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {isBusy ? "Saving…" : "Approve"}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onAction(row, "reject")}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] px-3.5 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        )}
      </div>

      {/* Single clean warning when AA terms need review (without duplicating StagedRowDiff's policyNote) */}
      {isAa && !hasPolicyNote && (
        <p className="mt-3 text-xs text-amber-200">
          Confirm Artificial Analysis license terms before publishing.
        </p>
      )}

      <StagedRowDiff entity={row.entity} payload={p} live={row.live ?? null} />

      <div className="mt-2.5 text-[11px] text-[var(--mute)]">
        <span className="font-mono">
          #{row.id} {slug}
        </span>
      </div>
    </article>
  );
}
