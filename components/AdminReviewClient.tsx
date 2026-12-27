"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AdminAnalyticsBar } from "@/components/admin/AdminAnalyticsBar";
import {
  AdminOpsStatusStrip,
  AdminSnapshotsPanel,
  AdminSyncRunsPanel,
} from "@/components/admin/AdminOpsPanels";
import { StagedChangeCard, type StagedCardRow } from "@/components/admin/StagedChangeCard";
import { Logo } from "@/components/Logo";
import type { OperationsOverview } from "@/lib/db/rollback";
import type { AdminAnalytics } from "@/lib/db/staging-review";

type AdminTab = "queue" | "snapshots" | "sync-runs" | "audit";
type StagingState = "pending" | "approved" | "rejected" | "all";
type EntityFilter = "all" | "model" | "price" | "score";

type StagedRow = StagedCardRow;

interface AuditEntry {
  id: number;
  actorGithubId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export function AdminReviewClient({ userLogin }: { userLogin: string }) {
  const [activeTab, setActiveTab] = useState<AdminTab>("queue");
  const [opsOverview, setOpsOverview] = useState<OperationsOverview | null>(null);
  const [opsLoading, setOpsLoading] = useState(true);
  const [opsError, setOpsError] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<AdminTab, HTMLButtonElement | null>>>({});
  const [stateFilter, setStateFilter] = useState<StagingState>("pending");
  const [entityFilter, setEntityFilter] = useState<EntityFilter>("all");
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [hideUnchanged, setHideUnchanged] = useState(true);
  const [rows, setRows] = useState<StagedRow[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditEntry[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmBatch, setConfirmBatch] = useState<"approve" | "reject" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [kindById, setKindById] = useState<Record<number, string>>({});
  const [tierById, setTierById] = useState<Record<number, string>>({});

  const loadData = useCallback(
    async (nextState: StagingState, nextDate: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ state: nextState, date: nextDate });
        const res = await fetch(`/api/admin/staging?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        if (res.status === 401) {
          window.location.reload();
          return;
        }
        const json = (await res.json()) as {
          rows?: StagedRow[];
          recentAudit?: AuditEntry[];
          analytics?: AdminAnalytics;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error ?? `Request failed (${res.status})`);
        }
        if (signal?.aborted) return;
        setRows(json.rows ?? []);
        setRecentAudit(json.recentAudit ?? []);
        setAnalytics(json.analytics ?? null);
        setSelectedIds([]);
        setConfirmBatch(null);
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setError(err instanceof Error ? err.message : "Could not load staged changes.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [],
  );

  const loadOps = useCallback(async (signal?: AbortSignal) => {
    setOpsLoading(true);
    setOpsError(null);
    try {
      const res = await fetch("/api/admin/ops", { cache: "no-store", signal });
      if (!signal?.aborted) {
        if (res.ok) {
          const json = (await res.json()) as OperationsOverview;
          setOpsOverview(json);
        } else {
          setOpsError("Could not load operations status.");
        }
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) return;
      setOpsError("Could not load operations status.");
    } finally {
      if (!signal?.aborted) setOpsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadData(stateFilter, selectedDate, controller.signal);
      }
    });
    return () => controller.abort();
  }, [loadData, stateFilter, selectedDate]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadOps(controller.signal);
      }
    });
    return () => controller.abort();
  }, [loadOps]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (entityFilter !== "all" && r.entity !== entityFilter) return false;
      if (hideUnchanged && r.isNoChange) return false;
      return true;
    });
  }, [rows, entityFilter, hideUnchanged]);

  const hiddenUnchangedCount = useMemo(
    () =>
      rows.filter(
        (r) => (entityFilter === "all" || r.entity === entityFilter) && Boolean(r.isNoChange),
      ).length,
    [rows, entityFilter],
  );

  const pendingVisibleRows = useMemo(
    () => filteredRows.filter((r) => r.state === "pending"),
    [filteredRows],
  );

  const allPendingSelected =
    pendingVisibleRows.length > 0 && pendingVisibleRows.every((r) => selectedIds.includes(r.id));

  const targetBatchIds = useMemo(() => {
    const visibleIds = new Set(pendingVisibleRows.map((r) => r.id));
    if (selectedIds.length > 0) return selectedIds.filter((id) => visibleIds.has(id));
    return pendingVisibleRows.map((r) => r.id);
  }, [selectedIds, pendingVisibleRows]);

  const batchIncludesAa = useMemo(
    () =>
      targetBatchIds.some((id) => {
        const r = pendingVisibleRows.find((item) => item.id === id);
        if (!r) return false;
        const p = r.payload ?? {};
        const pub = String(p.sourcePublisher ?? "").toLowerCase();
        return pub.includes("artificial analysis") || Boolean(p.aaScores);
      }),
    [targetBatchIds, pendingVisibleRows],
  );

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectAll = () => {
    if (allPendingSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingVisibleRows.map((r) => r.id));
    }
  };

  const handleBatchConfirm = async (action: "approve" | "reject") => {
    if (targetBatchIds.length === 0) return;
    setBatchBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/staging/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids: targetBatchIds }),
      });
      const json = (await res.json()) as {
        succeeded?: number[];
        failed?: Array<{ id: number; error: string }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? `Batch ${action} failed (${res.status})`);
      }
      const okCount = json.succeeded?.length ?? 0;
      const failCount = json.failed?.length ?? 0;
      setToast(
        `${action === "approve" ? "Approved" : "Rejected"} ${okCount} item${okCount === 1 ? "" : "s"}${failCount > 0 ? ` (${failCount} failed)` : ""}.`,
      );
      if (failCount > 0) {
        setError(`Failed IDs: ${json.failed!.map((f) => `#${f.id}`).join(", ")}`);
      }
      await Promise.all([loadData(stateFilter, selectedDate), loadOps()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete batch action.");
    } finally {
      setBatchBusy(false);
      setConfirmBatch(null);
    }
  };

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
      await Promise.all([loadData(stateFilter, selectedDate), loadOps()]);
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

  const handleSyncNow = async () => {
    setSyncBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/sync", { method: "POST" });
      const json = (await res.json()) as {
        result?: {
          stagedModels: number;
          autoPublishedModels?: number;
          autoUpdatedPrices?: number;
          stagedPrices: number;
          stagedScores: number;
          aaMatched: number;
        };
        error?: string;
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error ?? `Sync failed (${res.status})`);
      }
      const r = json.result;
      setToast(
        `Synced: +${r.autoPublishedModels ?? 0} auto models, +${r.autoUpdatedPrices ?? 0} auto prices, +${r.stagedPrices} prices, +${r.stagedScores} AA scores (${r.aaMatched} AA matched)`,
      );
      await Promise.all([loadData(stateFilter, selectedDate), loadOps()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run live sync.");
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <header className="sticky top-0 z-20 border-b border-[var(--line)] bg-[var(--paper)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="hover:opacity-80">
              <Logo />
            </Link>
            <span className="text-xs text-[var(--mute)]">Admin Review</span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="text-[var(--mute)]">
              Signed in as <strong className="text-[var(--ink)]">@{userLogin}</strong>
            </span>
            <button
              type="button"
              disabled={syncBusy}
              onClick={handleSyncNow}
              className="touch-target-44 rounded-full bg-[var(--ink)] px-3 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {syncBusy ? "Syncing…" : "Sync live APIs"}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="touch-target-44 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <AdminOpsStatusStrip overview={opsOverview} opsError={opsError} />

        <div
          role="tablist"
          aria-label="Admin sections"
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] p-1 text-xs"
        >
          {(
            [
              ["queue", "Queue"],
              ["snapshots", "Snapshots & Rollback"],
              ["sync-runs", "Sync Runs"],
              ["audit", "Audit Log"],
            ] as const
          ).map(([tabKey, label], index, allTabs) => {
            const selected = activeTab === tabKey;
            const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
              let nextIdx: number | null = null;
              if (e.key === "ArrowRight") nextIdx = (index + 1) % allTabs.length;
              else if (e.key === "ArrowLeft")
                nextIdx = (index - 1 + allTabs.length) % allTabs.length;
              else if (e.key === "Home") nextIdx = 0;
              else if (e.key === "End") nextIdx = allTabs.length - 1;
              if (nextIdx === null) return;
              e.preventDefault();
              const nextKey = allTabs[nextIdx]![0];
              setActiveTab(nextKey);
              tabRefs.current[nextKey]?.focus();
            };
            return (
              <button
                key={tabKey}
                ref={(el) => {
                  tabRefs.current[tabKey] = el;
                }}
                type="button"
                role="tab"
                id={`admin-tab-${tabKey}`}
                aria-selected={selected}
                aria-controls={`admin-panel-${tabKey}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tabKey)}
                onKeyDown={handleKeyDown}
                className={`min-h-[36px] rounded-full px-3.5 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                  selected
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === "queue" && (
          <div
            role="tabpanel"
            id="admin-panel-queue"
            aria-labelledby="admin-tab-queue"
            className="space-y-6"
          >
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
                      onClick={() => {
                        setEntityFilter(e);
                        setSelectedIds([]);
                        setConfirmBatch(null);
                      }}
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

                {hiddenUnchangedCount > 0 && (
                  <button
                    type="button"
                    aria-pressed={hideUnchanged}
                    onClick={() => {
                      setHideUnchanged((prev) => !prev);
                      setSelectedIds([]);
                      setConfirmBatch(null);
                    }}
                    className="px-2 py-1.5 text-[var(--mute)] underline underline-offset-4 transition-colors hover:text-[var(--ink)]"
                  >
                    {hideUnchanged
                      ? `Show ${hiddenUnchangedCount} unchanged`
                      : `Hide ${hiddenUnchangedCount} unchanged`}
                  </button>
                )}
              </div>
            </div>

            <AdminAnalyticsBar
              analytics={analytics}
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
            />

            {pendingVisibleRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={allPendingSelected}
                    onChange={toggleSelectAll}
                    className="h-3.5 w-3.5 accent-[var(--ink)]"
                  />
                  <span>
                    {selectedIds.length > 0
                      ? `${selectedIds.length} selected`
                      : `Select all (${pendingVisibleRows.length})`}
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => setConfirmBatch("approve")}
                    className="rounded-md bg-[var(--ink)] px-3 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {selectedIds.length > 0
                      ? `Approve selected (${selectedIds.length})`
                      : `Approve all (${pendingVisibleRows.length})`}
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => setConfirmBatch("reject")}
                    className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] disabled:opacity-50"
                  >
                    {selectedIds.length > 0
                      ? `Reject selected (${selectedIds.length})`
                      : `Reject all (${pendingVisibleRows.length})`}
                  </button>
                </div>
              </div>
            )}

            {confirmBatch && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs"
              >
                <div className="space-y-1 text-amber-100">
                  <p className="font-medium">
                    {confirmBatch === "approve" ? "Approve" : "Reject"} {targetBatchIds.length}{" "}
                    staged item{targetBatchIds.length === 1 ? "" : "s"}?
                  </p>
                  {confirmBatch === "approve" && batchIncludesAa && (
                    <p className="text-amber-200">
                      Warning: selection includes Artificial Analysis rows. Confirm license terms
                      before publishing.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchConfirm(confirmBatch)}
                    className="rounded-md bg-amber-200 px-3 py-1.5 font-medium text-[#121211] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {batchBusy ? "Working…" : `Confirm ${confirmBatch}`}
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => setConfirmBatch(null)}
                    className="rounded-md border border-amber-500/40 px-3 py-1.5 text-amber-100 hover:bg-amber-500/10"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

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
                {filteredRows.map((row) => (
                  <StagedChangeCard
                    key={row.id}
                    row={row}
                    selected={selectedIds.includes(row.id)}
                    isBusy={busyId === row.id}
                    kind={kindById[row.id] ?? ""}
                    tier={tierById[row.id] ?? ""}
                    onToggleSelect={toggleSelect}
                    onKindChange={(id, kind) => setKindById((prev) => ({ ...prev, [id]: kind }))}
                    onTierChange={(id, tier) => setTierById((prev) => ({ ...prev, [id]: tier }))}
                    onAction={(r, action) => void handleAction(r, action)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "snapshots" && (
          <div role="tabpanel" id="admin-panel-snapshots" aria-labelledby="admin-tab-snapshots">
            <AdminSnapshotsPanel
              snapshots={opsOverview?.snapshots ?? []}
              loading={opsLoading}
              onRollbackSuccess={async (msg) => {
                setToast(msg);
                await Promise.all([loadData(stateFilter, selectedDate), loadOps()]);
              }}
            />
          </div>
        )}

        {activeTab === "sync-runs" && (
          <div role="tabpanel" id="admin-panel-sync-runs" aria-labelledby="admin-tab-sync-runs">
            <AdminSyncRunsPanel syncRuns={opsOverview?.syncRuns ?? []} loading={opsLoading} />
          </div>
        )}

        {/* Audit Log */}
        {activeTab === "audit" && (
          <section
            role="tabpanel"
            id="admin-panel-audit"
            aria-labelledby="admin-tab-audit"
            className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
          >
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
        )}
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
