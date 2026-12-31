import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";
import { getModel } from "@/lib/data/repository";
import type { ModelItem } from "@/lib/data/types";
import { logError } from "@/lib/logging";
import { formatPrice, formatTokens } from "@/lib/pricing";

export const alt = "checkModels model card";
export const revalidate = 3600;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const BEST_FOR_MAX_CHARS = 90;

function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}…`;
}

export default async function OpenGraphImage({ params }: { params: Promise<{ model: string }> }) {
  const { model: slug } = await params;
  let model: ModelItem | null = null;
  let dbFailed = false;
  try {
    model = await getModel(slug);
  } catch (err) {
    dbFailed = true;
    logError("opengraph_get_model_failed", {
      slug,
      message: err instanceof Error ? err.message : String(err),
    });
  }

  if (dbFailed) {
    return new Response("Temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (!model) {
    notFound();
  }

  const title = model.name;
  const titleFontSize = title.length > 22 ? 56 : 72;

  const metaParts: string[] = [model.companyName];
  if (model.contextTokens !== null) {
    metaParts.push(`${formatTokens(model.contextTokens)} context`);
  }
  if (model.inputPerMtok !== null && model.outputPerMtok !== null) {
    metaParts.push(
      `${formatPrice(model.inputPerMtok)} / ${formatPrice(model.outputPerMtok)} per 1M`,
    );
  } else if (model.inputPerMtok !== null) {
    metaParts.push(`${formatPrice(model.inputPerMtok)} input per 1M`);
  } else if (model.outputPerMtok !== null) {
    metaParts.push(`${formatPrice(model.outputPerMtok)} output per 1M`);
  }
  const subtitle = metaParts.join(" · ");

  const footerText = truncateText(
    model.bestFor || "Pricing, context, and verified benchmarks",
    BEST_FOR_MAX_CHARS,
  );

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#121211",
        color: "#f4f1ea",
        padding: "64px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em" }}>checkModels</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        <div
          style={{
            fontSize: titleFontSize,
            fontWeight: 700,
            letterSpacing: "-0.04em",
            lineHeight: 1.05,
          }}
        >
          {title}
        </div>
        <div style={{ fontSize: 30, color: "#9b978e" }}>{subtitle}</div>
      </div>
      <div style={{ fontSize: 22, color: "#9b978e" }}>{footerText}</div>
    </div>,
    {
      ...size,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    },
  );
}
