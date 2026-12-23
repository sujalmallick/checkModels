import type { AdminAnalytics } from "@/lib/db/staging-review";

interface AdminAnalyticsBarProps {
  analytics: AdminAnalytics | null;
  selectedDate?: string;
  onDateChange?: (nextDate: string) => void;
}

export function AdminAnalyticsBar({
  analytics,
  selectedDate,
  onDateChange,
}: AdminAnalyticsBarProps) {
  if (!analytics) return null;

  const { today, byEntity, dailySeries, selectedDay } = analytics;
  const activeDate = selectedDate ?? selectedDay.date;
  const maxVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.staged, d.published, d.rejected)),
  );
  const entityTotal = Math.max(1, byEntity.model + byEntity.price + byEntity.score);

  const cards = [
    { label: "Came today", value: today.came, note: "UTC" },
    {
      label: "Published today",
      value: today.publishedTotal,
      note: `${today.autoPublishedModels} auto models · ${today.autoUpdatedPrices} auto prices · ${today.approved} manual`,
    },
    { label: "Rejected today", value: today.rejected, note: "Declined" },
    { label: "Pending total", value: today.pendingTotal, note: "Waiting review" },
  ];

  const isSelectedInSeries = dailySeries.some((d) => d.date === selectedDay.date);
  const tableRows = [
    ...(!isSelectedInSeries
      ? [
          {
            date: selectedDay.date,
            label: selectedDay.label,
            autoPublishedModels: selectedDay.autoPublishedModels,
            autoUpdatedPrices: selectedDay.autoUpdatedPrices,
            manualApproved: selectedDay.manualApproved,
            publishedTotal: selectedDay.publishedTotal,
            staged: selectedDay.staged,
            rejected: selectedDay.rejected,
          },
        ]
      : []),
    ...[...dailySeries].reverse().map((d) => ({
      date: d.date,
      label: d.label,
      autoPublishedModels: d.autoPublishedModels,
      autoUpdatedPrices: d.autoUpdatedPrices,
      manualApproved: d.approved,
      publishedTotal: d.published,
      staged: d.staged,
      rejected: d.rejected,
    })),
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
                Published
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
              aria-label="7-day staged, published, and rejected activity chart"
            >
              <line x1="0" y1="96" x2="420" y2="96" stroke="var(--line)" strokeWidth="1" />
              {dailySeries.map((day, idx) => {
                const groupX = idx * 60 + 12;
                const barW = 10;
                const hStaged = Math.round((day.staged / maxVal) * 78);
                const hPublished = Math.round((day.published / maxVal) * 78);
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
                      y={96 - hPublished}
                      width={barW}
                      height={Math.max(hPublished, day.published > 0 ? 2 : 0)}
                      rx="2"
                      fill="#10b981"
                    >
                      <title>{`${day.label}: ${day.published} published (${day.autoPublished} auto, ${day.approved} manual)`}</title>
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
                      style={{
                        width: `${count > 0 ? Math.max(pct, 4) : 0}%`,
                        backgroundColor: color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Published on day selector + compact daily breakdown */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-medium text-[var(--ink)]">Published on day</h2>
            <p className="mt-0.5 text-[11px] text-[var(--mute)]">
              UTC breakdown for {selectedDay.date} ({selectedDay.label}):{" "}
              <span className="font-mono text-[var(--ink)]">{selectedDay.publishedTotal}</span>{" "}
              total ({selectedDay.autoPublishedModels} auto models · {selectedDay.autoUpdatedPrices}{" "}
              auto prices · {selectedDay.manualApproved} manual · {selectedDay.staged} staged ·{" "}
              {selectedDay.rejected} rejected)
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--mute)]">
            <span>Inspect UTC date</span>
            <input
              type="date"
              aria-label="Published on day"
              value={activeDate}
              onChange={(e) => {
                const next = e.target.value;
                if (next && onDateChange) onDateChange(next);
              }}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
            />
          </label>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--line)] text-[var(--mute)]">
              <tr>
                <th className="py-1.5 pr-4 font-medium">Date</th>
                <th className="py-1.5 pr-4 font-medium">Auto Models</th>
                <th className="py-1.5 pr-4 font-medium">Auto Prices</th>
                <th className="py-1.5 pr-4 font-medium">Manual Approved</th>
                <th className="py-1.5 pr-4 font-medium">Total Published</th>
                <th className="py-1.5 pr-4 font-medium">Staged</th>
                <th className="py-1.5 font-medium">Rejected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] font-mono">
              {tableRows.map((row) => {
                const isSelected = row.date === selectedDay.date;
                return (
                  <tr
                    key={row.date}
                    className={isSelected ? "bg-[var(--paper)]/60 text-[var(--ink)]" : ""}
                  >
                    <td className="py-1.5 pr-4">
                      {onDateChange ? (
                        <button
                          type="button"
                          onClick={() => onDateChange(row.date)}
                          className={`text-left underline-offset-2 hover:underline ${
                            isSelected ? "font-semibold text-[var(--ink)]" : "text-[var(--mute)]"
                          }`}
                        >
                          {row.date} ({row.label})
                        </button>
                      ) : (
                        <span>
                          {row.date} ({row.label})
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-4 text-[var(--ink)]">{row.autoPublishedModels}</td>
                    <td className="py-1.5 pr-4 text-[var(--ink)]">{row.autoUpdatedPrices}</td>
                    <td className="py-1.5 pr-4 text-[var(--ink)]">{row.manualApproved}</td>
                    <td className="py-1.5 pr-4 font-semibold text-emerald-300">
                      {row.publishedTotal}
                    </td>
                    <td className="py-1.5 pr-4 text-[var(--mute)]">{row.staged}</td>
                    <td className="py-1.5 text-[var(--mute)]">{row.rejected}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
