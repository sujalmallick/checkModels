"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Logo } from "@/components/Logo";

type StagingState = "pending" | "approved" | "rejected" | "all";
type EntityFilter = "all" | "model" | "price" | "score";

interface StagedRow {
  id: number;
  entity: string;
  entityId: number | null;
  state: "pending" | "approved" | "rejected";
  confidence: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface AuditEntry {
  id: number;
  actorGithubId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

const KIND_OPTIONS = ["chat", "reasoning", "safety", "image", "voice", "search"] as const;

export function AdminReviewClient({ userLogin }: { userLogin: string }) {
  const [stateFilter, setStateFilter] = useState<StagingState>("pending");
  const [entityFilter, setEntityFilter] = useState<EntityFilter>("all");
  const [rows, setRows] = useState<StagedRow[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [kindById, setKindById] = useState<Record<number, string>>({});
  const [tierById, setTierById] = useState<Record<number, string>>({});

  const loadData = useCallback(async (nextState: StagingState) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/staging?state=${nextState}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.reload();
        return;
      }
      const json = (await res.json()) as {
        rows?: StagedRow[];
        recentAudit?: AuditEntry[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? `Request failed (${res.status})`);
      }
      setRows(json.rows ?? []);
      setRecentAudit(json.recentAudit ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load staged changes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = queueMicrotask(() => {
      void loadData(stateFilter);
    });
    return () => {
      void id;
    };
  }, [loadData, stateFilter]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const filteredRows = useMemo(() => {
    if (entityFilter === "all") return rows;
    return rows.filter((r) => r.entity === entityFilter);
  }, [rows, entityFilter]);

  const handleAction = async (row: StagedRow, action: "approve" | "reject") => {
    setBusyId(row.id);
    setError(null);
    try {
      const body =
        action === "approve"
          ? {
              action: "approve",
              kind: row.entity === "model" ? kindById[row.id] || undefined : undefined,
              tier: row.entity === "model" ? tierById[row.id]?.trim() || undefined : undefined,
            }
          : { action: "reject" };

      const res = await fetch(`/api/admin/staging/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? `Action failed (${res.status})`);
      }
      setToast(`${action === "approve" ? "Approved" : "Rejected"} #${row.id}.`);
      await loadData(stateFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete action.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <header className="sticky top-0 z-20 border-b border-[var(--line)] bg-[var(--paper)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="hover:opacity-80">
              <Logo />
            </Link>
            <span className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--mute)]">
              Admin Review
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="text-[var(--mute)]">
              Signed in as <strong className="text-[var(--ink)]">@{userLogin}</strong>
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Staged Changes
            </h1>
            <p className="mt-1 text-sm text-[var(--mute)]">
              Review live sync proposals before publishing to the public catalog. Prices are
              append-only and every action is recorded in the audit log.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div
              role="group"
              aria-label="Filter by state"
              className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5"
            >
              {(["pending", "approved", "rejected", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={stateFilter === s}
                  onClick={() => setStateFilter(s)}
                  className={`rounded-full px-3 py-1.5 capitalize transition-colors ${
                    stateFilter === s
                      ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                      : "text-[var(--mute)] hover:text-[var(--ink)]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Filter by entity"
              className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5"
            >
              {(["all", "model", "price", "score"] as const).map((e) => (
                <button
                  key={e}
                  type="button"
                  aria-pressed={entityFilter === e}
                  onClick={() => setEntityFilter(e)}
                  className={`rounded-full px-3 py-1.5 capitalize transition-colors ${
                    entityFilter === e
                      ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                      : "text-[var(--mute)] hover:text-[var(--ink)]"
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--mute)]">
            Loading staged changes&hellip;
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--mute)]">
            No {stateFilter === "all" ? "" : stateFilter} staged changes match this filter.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRows.map((row) => {
              const p = row.payload ?? {};
              const slug = String(p.slug ?? "—");
              const name = String(p.name ?? slug);
              const publisher = String(p.sourcePublisher ?? "Unknown");
              const sourceUrl = typeof p.sourceUrl === "string" ? p.sourceUrl : null;
              const isAa =
                publisher.toLowerCase().includes("artificial analysis") || Boolean(p.aaScores);
              const isBusy = busyId === row.id;

              return (
                <article
                  key={row.id}
                  className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono text-[var(--mute)]">#{row.id}</span>
                        <span className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-2.5 py-0.5 capitalize text-[var(--ink)]">
                          {row.entity}
                        </span>
                        <span className="rounded-full border border-[var(--line)] px-2.5 py-0.5 capitalize text-[var(--mute)]">
                          {row.state}
                        </span>
                        {isAa && (
                          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
                            Confirm AA license terms before publishing
                          </span>
                        )}
                      </div>
                      <h2 className="font-display mt-2 text-lg font-semibold tracking-tight">
                        {name}{" "}
                        <span className="font-mono text-xs font-normal text-[var(--mute)]">
                          ({slug})
                        </span>
                      </h2>
                      <p className="mt-1 text-xs text-[var(--mute)]">
                        Source: {publisher}
                        {sourceUrl && (
                          <>
                            {" · "}
                            <a
                              href={sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="underline underline-offset-2 hover:text-[var(--ink)]"
                            >
                              link
                            </a>
                          </>
                        )}
                        {row.confidence ? ` · confidence: ${row.confidence}` : ""}
                      </p>
                    </div>

                    {row.state === "pending" && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {row.entity === "model" && (
                          <>
                            <select
                              aria-label={`Kind for ${name}`}
                              value={kindById[row.id] ?? ""}
                              onChange={(e) =>
                                setKindById((prev) => ({ ...prev, [row.id]: e.target.value }))
                              }
                              className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-[var(--ink)]"
                            >
                              <option value="">Kind (optional)</option>
                              {KIND_OPTIONS.map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              aria-label={`Tier for ${name}`}
                              placeholder="Tier (e.g. Reviewed)"
                              value={tierById[row.id] ?? ""}
                              onChange={(e) =>
                                setTierById((prev) => ({ ...prev, [row.id]: e.target.value }))
                              }
                              className="w-36 rounded-full border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 text-[var(--ink)] placeholder:text-[var(--mute)]"
                            />
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(row, "approve")}
                          className="rounded-full bg-[var(--ink)] px-4 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {isBusy ? "Working…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(row, "reject")}
                          className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-4 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>

                  <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 font-mono text-[11px] leading-relaxed text-[var(--mute)]">
                    {JSON.stringify(p, null, 2)}
                  </pre>
                </article>
              );
            })}
          </div>
        )}

        {/* Audit Log */}
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-semibold tracking-tight">Recent Audit Log</h2>
          {recentAudit.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--mute)]">No audit entries yet.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--line)] text-[var(--mute)]">
                  <tr>
                    <th className="py-2 pr-4 font-medium">ID</th>
                    <th className="py-2 pr-4 font-medium">Action</th>
                    <th className="py-2 pr-4 font-medium">Target</th>
                    <th className="py-2 pr-4 font-medium">Actor</th>
                    <th className="py-2 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)] font-mono">
                  {recentAudit.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2 pr-4 text-[var(--mute)]">#{entry.id}</td>
                      <td className="py-2 pr-4 text-[var(--ink)]">{entry.action}</td>
                      <td className="py-2 pr-4 text-[var(--mute)]">
                        {entry.targetType}:{entry.targetId}
                      </td>
                      <td className="py-2 pr-4 text-[var(--mute)]">{entry.actorGithubId}</td>
                      <td className="py-2 text-[var(--mute)]">
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
