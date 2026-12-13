import { formatPrice, outputPriceLogRatio } from "@/lib/pricing";

interface PriceCellProps {
  inputPerMtok: number | null;
  outputPerMtok: number | null;
}

export function PriceCell({ inputPerMtok, outputPerMtok }: PriceCellProps) {
  const ratio = outputPriceLogRatio(outputPerMtok);
  const pct = Math.round(ratio * 100);

  return (
    <div className="min-w-[120px]">
      <div className="font-mono text-[13px] tabular-nums">
        <span>{formatPrice(inputPerMtok)}</span>
        <span className="mx-1 text-[var(--mute)]">/</span>
        <span>{formatPrice(outputPerMtok)}</span>
      </div>
      <div
        className={`mt-1.5 h-[2px] w-full overflow-hidden bg-[var(--line)] ${
          outputPerMtok === null ? "opacity-35" : ""
        }`}
        aria-hidden="true"
        title={outputPerMtok === null ? "Price not published" : `Output $${outputPerMtok}/1M`}
      >
        <div
          className="h-full bg-[var(--ink)] transition-all duration-300"
          style={{ width: `${outputPerMtok === null ? 0 : Math.max(pct, 4)}%` }}
        />
      </div>
    </div>
  );
}
