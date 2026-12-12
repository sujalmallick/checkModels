"use client";

import Link from "next/link";
import { useState } from "react";

export interface AdminStagingItem {
  id: number;
  entity: string;
  entityId: number | null;
  payload: Record<string, unknown>;
  confidence: string | null;
  state: string;
  createdAt: string;
}

export interface AdminSnapshotItem {
  id: number;
  modelId: number;
  snapshotData: Record<string, unknown>;
  createdBy: string;
  rolledBackAt: string | null;
  createdAt: string;
}

export interface AdminAuditItem {
  id: number;
  actorGithubId: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

interface AdminQueueClientProps {
  githubId: string;
  initialPending: AdminStagingItem[];
  initialSnapshots: AdminSnapshotItem[];
  initialLogs: AdminAuditItem[];
}

export function AdminQueueClient({
  githubId,
  initialPending,
  initialSnapshots,
  initialLogs,
}: AdminQueueClientProps) {
  const [pending, setPending] = useState(initialPending);
  const [snapshots, setSnapshots] = useState(initialSnapshots);
  const [logs, setLogs] = useState(initialLogs);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const reloadQueue = async () => {
    const res = await fetch("/api/admin/staging", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      pending: AdminStagingItem[];
      snapshots: AdminSnapshotItem[];
      logs: AdminAuditItem[];
    };
    setPending(data.pending);
    setSnapshots(data.snapshots);
    setLogs(data.logs);
  };

  const handleStagingAction = async (action: "approve" | "reject", stagingChangeId: number) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/staging", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, stagingChangeId }),
      });
      if (!res.ok) {
        setStatusMsg("Action failed.");
        return;
      }
      setStatusMsg(action === "approve" ? "Published change." : "Rejected change.");
      await reloadQueue();
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (snapshotId: number) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId }),
      });
      if (!res.ok) {
        setStatusMsg("Rollback failed.");
        return;
      }
      setStatusMsg(`Rolled back snapshot #${snapshotId}.`);
      await reloadQueue();
    } finally {
      setBusy(false);
    }
  };

  const handleManualSync = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/sync", { method: "POST" });
      if (!res.ok) {
        setStatusMsg("Live sync failed.");
        return;
      }
      setStatusMsg("Live sync completed and cache revalidated.");
      await reloadQueue();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)]">Admin Review</h1>
          <p className="text-xs text-[var(--mute)]">Signed in as GitHub ID {githubId}</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleManualSync}
            className="rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] disabled:opacity-50"
          >
            Run Live Sync
          </button>
          <Link
            href="/api/auth/signout"
            prefetch={false}
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs text-[var(--ink)] hover:border-[var(--ink)]"
          >
            Sign out
          </Link>
        </div>
      </div>

      {statusMsg && (
        <p
          role="status"
          className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs text-[var(--ink)]"
        >
          {statusMsg}
        </p>
      )}

      {/* Pending Review Queue */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-medium text-[var(--ink)]">
          Staging Queue ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">No pending staged changes.</p>
        ) : (
          <div className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            {pending.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-medium text-[var(--ink)]">
                    #{item.id} · {item.entity} (confidence {item.confidence ?? "—"})
                  </p>
                  <pre className="max-w-2xl overflow-x-auto font-mono text-[11px] text-[var(--mute)]">
                    {JSON.stringify(item.payload)}
                  </pre>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStagingAction("approve", item.id)}
                    className="rounded-full bg-[var(--ink)] px-3.5 py-1.5 text-[var(--paper)] disabled:opacity-50"
                  >
                    Approve &amp; Publish
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStagingAction("reject", item.id)}
                    className="rounded-full border border-[var(--line)] px-3.5 py-1.5 text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Publish Snapshots (Rollback) */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-medium text-[var(--ink)]">
          Publish Snapshots ({snapshots.length})
        </h2>
        {snapshots.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">No publish snapshots recorded yet.</p>
        ) : (
          <div className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-medium text-[var(--ink)]">
                    Snapshot #{snap.id} · Model #{snap.modelId} · {snap.createdAt}
                  </p>
                  <pre className="max-w-2xl overflow-x-auto font-mono text-[11px] text-[var(--mute)]">
                    {JSON.stringify(snap.snapshotData)}
                  </pre>
                </div>
                {snap.rolledBackAt ? (
                  <span className="text-[var(--mute)]">Rolled back {snap.rolledBackAt}</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRollback(snap.id)}
                    className="rounded-full border border-[var(--line)] px-3.5 py-1.5 text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-50"
                  >
                    Rollback
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Audit Log */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-medium text-[var(--ink)]">
          Audit Log ({logs.length})
        </h2>
        {logs.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">No audit events yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)]">
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-3 py-2.5 font-medium">Actor</th>
                  <th className="px-3 py-2.5 font-medium">Action</th>
                  <th className="px-3 py-2.5 font-medium">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 font-mono text-[var(--mute)]">{l.createdAt}</td>
                    <td className="px-3 py-2 font-mono text-[var(--ink)]">{l.actorGithubId}</td>
                    <td className="px-3 py-2 font-medium text-[var(--ink)]">{l.action}</td>
                    <td className="px-3 py-2 font-mono text-[var(--mute)]">
                      {l.targetType}:{l.targetId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
