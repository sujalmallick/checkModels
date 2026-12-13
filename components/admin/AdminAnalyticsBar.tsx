import type { AdminAnalytics } from "@/lib/db/staging-review";

interface AdminAnalyticsBarProps {
  analytics: AdminAnalytics | null;
}

export function AdminAnalyticsBar({ analytics }: AdminAnalyticsBarProps) {
  if (!analytics) return null;

  const { today, byEntity, dailySeries } = analytics;
  const maxVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.staged, d.approved, d.rejected)),
  );
  const entityTotal = Math.max(1, byEntity.model + byEntity.price + byEntity.score);

  const cards = [
    { label: "Came today", value: today.came, note: "UTC" },
    { label: "Approved today", value: today.approved, note: "Published" },
    { label: "Rejected today", value: today.rejected, note: "Declined" },
    { label: "Pending total", value: today.pendingTotal, note: "Waiting review" },
  ];

  return (
    <section aria-label="Staging analytics" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4"
          >
            <p className="text-xs text-[var(--mute)]">{card.label}</p>
            <p className="font-display mt-1 text-2xl font-semibold tracking-tight text-[var(--ink)]">
              {card.value}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--mute)]">{card.note}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {/* 7-day activity chart */}
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-[var(--ink)]">Last 7 days activity</h2>
            <div className="flex items-center gap-3 text-[11px] text-[var(--mute)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#71717a]" />
                Staged
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#10b981]" />
                Approved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#f59e0b]" />
                Rejected
              </span>
            </div>
          </div>

          <div className="mt-4">
            <svg
              viewBox="0 0 420 120"
              className="h-[120px] w-full"
              role="img"
              aria-label="7-day staged, approved, and rejected activity chart"
            >
              <line x1="0" y1="96" x2="420" y2="96" stroke="var(--line)" strokeWidth="1" />
              {dailySeries.map((day, idx) => {
                const groupX = idx * 60 + 12;
                const barW = 10;
                const hStaged = Math.round((day.staged / maxVal) * 78);
                const hApproved = Math.round((day.approved / maxVal) * 78);
                const hRejected = Math.round((day.rejected / maxVal) * 78);
                return (
                  <g key={day.date}>
                    <rect
                      x={groupX}
                      y={96 - hStaged}
                      width={barW}
                      height={Math.max(hStaged, day.staged > 0 ? 2 : 0)}
                      rx="2"
                      fill="#71717a"
                    >
                      <title>{`${day.label}: ${day.staged} staged`}</title>
                    </rect>
                    <rect
                      x={groupX + 12}
                      y={96 - hApproved}
                      width={barW}
                      height={Math.max(hApproved, day.approved > 0 ? 2 : 0)}
                      rx="2"
                      fill="#10b981"
                    >
                      <title>{`${day.label}: ${day.approved} approved`}</title>
                    </rect>
                    <rect
                      x={groupX + 24}
                      y={96 - hRejected}
                      width={barW}
                      height={Math.max(hRejected, day.rejected > 0 ? 2 : 0)}
                      rx="2"
                      fill="#f59e0b"
                    >
                      <title>{`${day.label}: ${day.rejected} rejected`}</title>
                    </rect>
                    <text
                      x={groupX + 17}
                      y="112"
                      textAnchor="middle"
                      className="fill-[var(--mute)] font-mono text-[9px]"
                    >
                      {day.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Pending breakdown by entity */}
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <h2 className="text-xs font-medium text-[var(--ink)]">Pending breakdown</h2>
          <div className="mt-4 space-y-3 text-xs">
            {(
              [
                ["Models", byEntity.model, "#3b82f6"],
                ["Prices", byEntity.price, "#10b981"],
                ["Scores", byEntity.score, "#f59e0b"],
              ] as const
            ).map(([label, count, color]) => {
              const pct = Math.round((count / entityTotal) * 100);
              return (
                <div key={label}>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--mute)]">{label}</span>
                    <span className="font-mono text-[var(--ink)]">{count}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${count > 0 ? Math.max(pct, 4) : 0}%`, backgroundColor: color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
