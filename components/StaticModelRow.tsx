import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { formatTokens } from "@/lib/pricing";
import { formatOpenWeightsInline, resolveBestFor } from "@/lib/model-display";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { PriceCell } from "@/components/PriceCell";

interface StaticModelRowProps {
  model: ModelItem;
  /** Show company logo and name inline (useful on cross-lab pages like /use/*). */
  showCompany?: boolean;
}

export function StaticModelRowHeader() {
  return (
    <div className="hidden border-b border-[var(--line)] py-2 text-xs font-medium uppercase tracking-wider text-[var(--mute)] sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] sm:gap-5">
      <span>Model &amp; API ID</span>
      <span>Best for</span>
      <span className="text-right">Context</span>
      <span className="min-w-[120px]">In / Out per 1M</span>
    </div>
  );
}

/**
 * Shared SSR model directory row used by /c/[company] and /use/[usecase].
 */
export function StaticModelRow({ model, showCompany = false }: StaticModelRowProps) {
  const openWeightsLabel = formatOpenWeightsInline(model.openWeights, model.license);

  return (
    <article className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] sm:items-center sm:gap-5">
      <div className="min-w-0">
        {showCompany ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CompanyLogo slug={model.companySlug} size={16} />
            <Link
              href={`/m/${model.slug}`}
              className="font-display text-base font-semibold hover:underline"
            >
              {model.name}
            </Link>
            <span className="text-xs text-[var(--mute)]">{model.companyName}</span>
          </div>
        ) : (
          <Link
            href={`/m/${model.slug}`}
            className="font-display text-base font-semibold hover:underline"
          >
            {model.name}
          </Link>
        )}
        <div
          className={`mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-[var(--mute)] ${
            showCompany ? "pl-6" : ""
          }`}
        >
          <CopyApiIdButton apiId={model.apiId} compact />
          {openWeightsLabel && <span>· {openWeightsLabel}</span>}
        </div>
      </div>
      <p className="min-w-0 text-sm text-[var(--ink)]/90">{resolveBestFor(model)}</p>
      <span className="font-mono text-[13px] tabular-nums sm:text-right">
        {formatTokens(model.contextTokens)}
      </span>
      <PriceCell inputPerMtok={model.inputPerMtok} outputPerMtok={model.outputPerMtok} />
    </article>
  );
}
