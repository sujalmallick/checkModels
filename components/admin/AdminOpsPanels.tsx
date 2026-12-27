"use client";

import Link from "next/link";
import { useState } from "react";
import type { OperationsOverview, SnapshotListItem, SyncRunListItem } from "@/lib/db/rollback";

const STATUS_STYLE: Record<SyncRunListItem["status"], string> = {
  succeeded: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  partial: "border-amber-500/35 bg-amber-500/10 text-amber-200",
  failed: "border-red-500/35 bg-red-500/10 text-red-300",
  running: "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)]",
};

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : iso;
}

function fmtPricePair(val: unknown): string {
  if (!val || typeof val !== "object") return "—";
  const obj = val as { inputPerMtok?: unknown; outputPerMtok?: unknown };
  const inp = obj.inputPerMtok;
  const out = obj.outputPerMtok;
  if (inp == null && out == null) return "—";
  const inpStr = inp != null ? `$${inp}` : "—";
  const outStr = out != null ? `$${out}` : "—";
  return `${inpStr} / ${outStr}`;
}

export function AdminOpsStatusStrip({
  overview,
  opsError = null,
}: {
  overview: OperationsOverview | null;
  opsError?: string | null;
}) {
  const last = overview?.lastSync ?? null;
  const pending = overview ? String(overview.pendingCount) : "—";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium uppercase tracking-wider text-[var(--mute)]">Operations</span>
        {opsError ? (
          <span role="alert" className="text-amber-200">
            {opsError}
          </span>
        ) : last ? (
          <span className="inline-flex items-center gap-2">
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_STYLE[last.status]}`}
            >
              {last.status}
            </span>
            <span className="text-[var(--mute)]">
              Last sync ({last.source} · {last.trigger}):{" "}
              <strong className="font-mono text-[var(--ink)]">{fmtTime(last.startedAt)}</strong>
            </span>
          </span>
        ) : (
          <span className="text-[var(--mute)]">No recorded sync runs yet</span>
        )}
      </div>

      <span className="font-mono text-[var(--mute)]">
        Pending queue: <strong className="text-[var(--ink)]">{pending}</strong>
      </span>
    </div>
  );
}

export function AdminSnapshotsPanel({
  snapshots,
  loading,
  onRollbackSuccess,
}: {
  snapshots: SnapshotListItem[];
  loading: boolean;
  onRollbackSuccess: (msg: string) => Promise<void>;
}) {
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async (snapshotId: number) => {
    setBusyId(snapshotId);
    setError(null);
    try {
      const res = await fetch("/api/admin/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snapshotId,
          reason: reason.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string; modelSlug?: string };
      if (!res.ok) {
        throw new Error(json.error ?? `Rollback failed (${res.status})`);
      }
      setConfirmId(null);
      setReason("");
      await onRollbackSuccess(
        `Rolled back snapshot #${snapshotId}${json.modelSlug ? ` (${json.modelSlug})` : ""}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not roll back snapshot.");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--mute)]">
        Loading publish snapshots&hellip;
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight">
          Snapshots &amp; Rollback
        </h2>
        <p className="mt-1 text-xs text-[var(--mute)]">
          Every published price change records a snapshot. Roll back the latest active price for a
          model with one click.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
        >
          {error}
        </div>
      )}

      {snapshots.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--mute)]">No publish snapshots yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-[var(--line)] text-[var(--mute)]">
              <tr>
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">Model</th>
                <th className="py-2 pr-3 font-medium">Price Change</th>
                <th className="py-2 pr-3 font-medium">By</th>
                <th className="py-2 pr-3 font-medium">Published</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {snapshots.map((snap) => {
                const isConfirming = confirmId === snap.id;
                const prev = snap.snapshotData?.previous;
                const next = snap.snapshotData?.next;
                return (
                  <tr key={snap.id}>
                    <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">#{snap.id}</td>
                    <td className="py-2.5 pr-3">
                      <Link
                        href={`/m/${snap.modelSlug}`}
                        className="font-medium text-[var(--ink)] underline-offset-2 hover:underline"
                      >
                        {snap.modelName}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">
                      {fmtPricePair(prev)} &rarr;{" "}
                      <span className="text-[var(--ink)]">{fmtPricePair(next)}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">{snap.createdBy}</td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">
                      {fmtTime(snap.createdAt)}
                    </td>
                    <td className="py-2.5 text-right">
                      {snap.rolledBackAt ? (
                        <span className="rounded-full border border-[var(--line)] px-2 py-0.5 text-[11px] text-[var(--mute)]">
                          Rolled back
                        </span>
                      ) : !isConfirming ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmId(snap.id);
                            setReason("");
                            setError(null);
                          }}
                          className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--ink)]"
                        >
                          Roll back
                        </button>
                      ) : (
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <input
                            type="text"
                            aria-label="Rollback reason"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Reason (optional)"
                            maxLength={300}
                            className="w-36 rounded-md border border-[var(--line)] bg-[var(--paper)] px-2 py-1 text-[11px] text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            disabled={busyId === snap.id}
                            onClick={() => void handleConfirm(snap.id)}
                            className="rounded-md bg-amber-200 px-2.5 py-1 text-[11px] font-medium text-[#121211] disabled:opacity-50"
                          >
                            {busyId === snap.id ? "Rolling back…" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === snap.id}
                            onClick={() => setConfirmId(null)}
                            className="rounded-md border border-[var(--line)] px-2 py-1 text-[11px] text-[var(--mute)] hover:text-[var(--ink)]"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AdminSyncRunsPanel({
  syncRuns,
  loading,
}: {
  syncRuns: SyncRunListItem[];
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--mute)]">
        Loading sync runs&hellip;
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight">Sync Runs</h2>
        <p className="mt-1 text-xs text-[var(--mute)]">
          Execution ledger of automated and manual catalog syncs, including warnings and failures.
        </p>
      </div>

      {syncRuns.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--mute)]">No sync runs recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-[var(--line)] text-[var(--mute)]">
              <tr>
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Source / Trigger</th>
                <th className="py-2 pr-3 font-medium">Published</th>
                <th className="py-2 pr-3 font-medium">Staged</th>
                <th className="py-2 pr-3 font-medium">Duration</th>
                <th className="py-2 font-medium">Started</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {syncRuns.map((run) => (
                <tr key={run.id}>
                  <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">#{run.id}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_STYLE[run.status]}`}
                    >
                      {run.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--ink)]">
                    {run.source}
                    <span className="ml-1.5 text-[var(--mute)]">({run.trigger})</span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">
                    +{run.autoPublishedModels}m / +{run.autoUpdatedPrices}p / +{run.autoFilledSpecs}
                    s
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">
                    +{run.stagedModels}m / +{run.stagedPrices}p / +{run.stagedScores}sc
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--mute)]">
                    {run.durationMs !== null ? `${(run.durationMs / 1000).toFixed(1)}s` : "—"}
                  </td>
                  <td className="py-2.5 font-mono text-[var(--mute)]">
                    <div>{fmtTime(run.startedAt)}</div>
                    {run.errorMessage && (
                      <div className="mt-0.5 max-w-[260px] truncate text-[11px] text-red-300">
                        {run.errorMessage}
                      </div>
                    )}
                    {!run.errorMessage && run.warnings.length > 0 && (
                      <div className="mt-0.5 max-w-[260px] truncate text-[11px] text-amber-200">
                        {run.warnings[0]}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
