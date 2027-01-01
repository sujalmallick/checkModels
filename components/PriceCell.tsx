import { estimateWorkloadCost, formatUsd, WORKLOAD_PRESETS } from "@/lib/calculator";
import {
  formatPrice,
  formatTokenPricePair,
  hasPublishedTokenPrice,
  outputPriceLogRatio,
} from "@/lib/pricing";

export type PriceDisplayMode = "per-mtok" | "per-10k-chats";

interface PriceCellProps {
  inputPerMtok: number | null;
  outputPerMtok: number | null;
  cachedInputPerMtok?: number | null;
  displayMode?: PriceDisplayMode;
}

const TEN_K_CHAT_MULTIPLIER = 10_000;

export function PriceCell({
  inputPerMtok,
  outputPerMtok,
  cachedInputPerMtok = null,
  displayMode = "per-mtok",
}: PriceCellProps) {
  const published = hasPublishedTokenPrice(inputPerMtok, outputPerMtok);
  const ratio = outputPriceLogRatio(published ? outputPerMtok : null);
  const pct = Math.round(ratio * 100);

  if (displayMode === "per-10k-chats") {
    const estimate = estimateWorkloadCost(
      { inputPerMtok, outputPerMtok, cachedInputPerMtok },
      {
        inputTokensPerReq: WORKLOAD_PRESETS.chat.inputTokensPerReq,
        outputTokensPerReq: WORKLOAD_PRESETS.chat.outputTokensPerReq,
        requestsPerDay: TEN_K_CHAT_MULTIPLIER,
        cacheHitRatio: WORKLOAD_PRESETS.chat.cacheHitRatio,
      },
    );
    const label =
      estimate.hasPricing && estimate.dailyUsd !== null ? formatUsd(estimate.dailyUsd) : "—";

    return (
      <div className="min-w-[120px]">
        <div
          className="font-mono text-[13px] tabular-nums"
          title="Based on 10,000 typical chats (1,500 in / 400 out tokens, 20% cached)"
        >
          <span>{label}</span>
          {estimate.hasPricing && <span className="ml-1 text-[11px] text-[var(--mute)]">/10K</span>}
        </div>
        <div
          className={`mt-1.5 h-[2px] w-full overflow-hidden bg-[var(--line)] ${
            !published ? "opacity-35" : ""
          }`}
          aria-hidden="true"
        >
          <div
            className="h-full bg-[var(--ink)] transition-all duration-300"
            style={{ width: `${!published ? 0 : Math.max(pct, 4)}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-[120px]">
      <div className="font-mono text-[13px] tabular-nums">
        <span>{published ? formatTokenPricePair(inputPerMtok, outputPerMtok) : "— / —"}</span>
      </div>
      <div
        className={`mt-1.5 h-[2px] w-full overflow-hidden bg-[var(--line)] ${
          !published ? "opacity-35" : ""
        }`}
        aria-hidden="true"
        title={!published ? "Price not published" : `Output ${formatPrice(outputPerMtok)}/1M`}
      >
        <div
          className="h-full bg-[var(--ink)] transition-all duration-300"
          style={{ width: `${!published ? 0 : Math.max(pct, 4)}%` }}
        />
      </div>
    </div>
  );
}
