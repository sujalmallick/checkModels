import { ImageResponse } from "next/og";
import { SITE_URL } from "@/lib/seo";

export const alt = "checkModels — AI Model Directory";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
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
        padding: "56px 64px",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              border: "2px solid #f4f1ea",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: 999,
                backgroundColor: "#f4f1ea",
              }}
            />
          </div>
          <span style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em" }}>
            checkModels
          </span>
        </div>
        <span
          style={{
            fontSize: 18,
            color: "#9b978e",
            border: "1px solid rgba(244, 241, 234, 0.16)",
            borderRadius: 999,
            padding: "8px 18px",
          }}
        >
          {new URL(SITE_URL).host}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 20,
          maxWidth: 940,
        }}
      >
        <div
          style={{
            fontSize: 68,
            fontWeight: 700,
            lineHeight: 1.06,
            letterSpacing: "-0.03em",
          }}
        >
          Compare AI models without the noise.
        </div>
        <div
          style={{
            fontSize: 26,
            lineHeight: 1.35,
            color: "#9b978e",
          }}
        >
          Pricing, context windows, open-weights licenses, and source-linked benchmarks in one
          minimal directory.
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(244, 241, 234, 0.14)",
          paddingTop: 24,
          fontSize: 18,
          color: "#9b978e",
        }}
      >
        <span>Pricing: official provider rates</span>
        <span>Benchmarks: independent &amp; lab-reported</span>
      </div>
    </div>,
    { ...size },
  );
}
