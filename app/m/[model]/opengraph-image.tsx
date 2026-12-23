import { ImageResponse } from "next/og";
import { getModel } from "@/lib/data/repository";
import type { ModelItem } from "@/lib/data/types";
import { formatPrice, formatTokens } from "@/lib/pricing";

export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default async function OpenGraphImage({ params }: { params: Promise<{ model: string }> }) {
  const { model: slug } = await params;
  let model: ModelItem | null = null;
  try {
    model = await getModel(slug);
  } catch {
    model = null;
  }

  const title = model ? model.name : "checkModels";
  const subtitle = model
    ? `${model.companyName} · ${formatTokens(model.contextTokens)} context · ${formatPrice(model.inputPerMtok)} / ${formatPrice(model.outputPerMtok)} per 1M`
    : "AI Model Directory";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#f4f1ea",
        color: "#141414",
        padding: "64px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em" }}>checkModels</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        <div style={{ fontSize: 72, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.05 }}>
          {title}
        </div>
        <div style={{ fontSize: 30, color: "#6a665f" }}>{subtitle}</div>
      </div>
      <div style={{ fontSize: 22, color: "#86827a" }}>
        {model?.bestFor || "Pricing, context, and verified benchmarks"}
      </div>
    </div>,
    { ...size },
  );
}
