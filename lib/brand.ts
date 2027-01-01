export interface BrandPalette {
  cardBg: string;
  cardSpine: string;
  cardInk: string;
  accent: string;
  verified: boolean;
  sourceNote: string;
}

const DARK_INK = "#141414";
const LIGHT_INK = "#f4f1ea";

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return [0, 0, 0];
  }
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function rgbToLab(hex: string): [number, number, number] {
  const [r8, g8, b8] = parseHex(hex);
  const r = srgbToLinear(r8);
  const g = srgbToLinear(g8);
  const b = srgbToLinear(b8);

  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 1.0;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 perceptual color distance between two hex colors. */
export function deltaE76(hexA: string, hexB: string): number {
  const [L1, a1, b1] = rgbToLab(hexA);
  const [L2, a2, b2] = rgbToLab(hexB);
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2);
}

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) => lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Generates a deterministic, dark-theme-friendly brand palette from a company
 * slug using FNV-1a + golden angle hue spacing, ensuring >= 4.5:1 WCAG contrast.
 */
export function generateBrandPalette(slug: string): BrandPalette {
  const hash = fnv1aHash(slug);
  const hue = (hash * 137.508) % 360;
  const saturation = 46;
  let lightness = 24;
  let cardBg = hslToHex(hue, saturation, lightness);

  while (contrastRatio(cardBg, LIGHT_INK) < 4.5 && lightness > 10) {
    lightness -= 2;
    cardBg = hslToHex(hue, saturation, lightness);
  }

  const cardSpine = hslToHex(hue, 72, 54);
  return {
    cardBg,
    cardSpine,
    cardInk: LIGHT_INK,
    accent: cardSpine,
    verified: false,
    sourceNote: "Deterministically generated from slug via golden-angle HSL.",
  };
}

export const BRAND_PALETTES: Record<string, BrandPalette> = {
  anthropic: {
    cardBg: "#f2e6dc",
    cardSpine: "#d97757",
    cardInk: DARK_INK,
    accent: "#d97757",
    verified: true,
    sourceNote: "Official Anthropic warm sand & terracotta.",
  },
  openai: {
    cardBg: "#141414",
    cardSpine: "#10a37f",
    cardInk: LIGHT_INK,
    accent: "#10a37f",
    verified: true,
    sourceNote: "Official OpenAI obsidian & emerald.",
  },
  google: {
    cardBg: "#1d4fd6",
    cardSpine: "#4285f4",
    cardInk: LIGHT_INK,
    accent: "#3186ff",
    verified: true,
    sourceNote: "Official Google / Gemini cobalt blue.",
  },
  xai: {
    cardBg: "#b9b7b2",
    cardSpine: "#141414",
    cardInk: DARK_INK,
    accent: "#9b978e",
    verified: true,
    sourceNote: "Official xAI monochrome steel.",
  },
  meta: {
    cardBg: "#dce8fb",
    cardSpine: "#0668e1",
    cardInk: DARK_INK,
    accent: "#0082fb",
    verified: true,
    sourceNote: "Official Meta blue tint & primary blue.",
  },
  deepseek: {
    cardBg: "#162447",
    cardSpine: "#4d6bfe",
    cardInk: LIGHT_INK,
    accent: "#4d6bfe",
    verified: true,
    sourceNote: "Official DeepSeek deep navy & electric blue.",
  },
  mistral: {
    cardBg: "#f26b1d",
    cardSpine: "#c9520f",
    cardInk: DARK_INK,
    accent: "#fa500f",
    verified: true,
    sourceNote: "Official Mistral tangerine orange.",
  },
  cohere: {
    cardBg: "#39594d",
    cardSpine: "#ff7759",
    cardInk: "#fafafa",
    accent: "#39594d",
    verified: true,
    sourceNote: "Official Cohere pine green & coral.",
  },
  qwen: {
    cardBg: "#6950ef",
    cardSpine: "#4b36c7",
    cardInk: "#ffffff",
    accent: "#6950ef",
    verified: true,
    sourceNote: "Official Qwen violet.",
  },
  "alibaba-qwen": {
    cardBg: "#311b6b",
    cardSpine: "#7b61ff",
    cardInk: LIGHT_INK,
    accent: "#7b61ff",
    verified: true,
    sourceNote: "Alibaba (Qwen) deep indigo variant distinct from qwen violet.",
  },
  perplexity: {
    cardBg: "#112a2e",
    cardSpine: "#1fb8cd",
    cardInk: "#f0fdfa",
    accent: "#1fb8cd",
    verified: true,
    sourceNote: "Official Perplexity dark teal & cyan.",
  },
  moonshot: {
    cardBg: "#334155",
    cardSpine: "#38bdf8",
    cardInk: LIGHT_INK,
    accent: "#38bdf8",
    verified: false,
    sourceNote: "Inferred Moonshot / Kimi slate & sky cyan.",
  },
  "z-ai": {
    cardBg: "#4a1d3a",
    cardSpine: "#ec4899",
    cardInk: LIGHT_INK,
    accent: "#ec4899",
    verified: false,
    sourceNote: "Inferred Z.ai plum & magenta.",
  },
  minimax: {
    cardBg: "#4a3512",
    cardSpine: "#f59e0b",
    cardInk: LIGHT_INK,
    accent: "#f59e0b",
    verified: false,
    sourceNote: "Inferred MiniMax warm amber.",
  },
  microsoft: {
    cardBg: "#005a9e",
    cardSpine: "#00a4ef",
    cardInk: LIGHT_INK,
    accent: "#00a4ef",
    verified: true,
    sourceNote: "Official Microsoft Fluent blue.",
  },
  amazon: {
    cardBg: "#ff9900",
    cardSpine: "#232f3e",
    cardInk: DARK_INK,
    accent: "#ff9900",
    verified: true,
    sourceNote: "Official Amazon orange & squid ink.",
  },
  nvidia: {
    cardBg: "#76b900",
    cardSpine: "#5a8f00",
    cardInk: DARK_INK,
    accent: "#76b900",
    verified: true,
    sourceNote: "Official NVIDIA green.",
  },
  tencent: {
    cardBg: "#056b7a",
    cardSpine: "#0ea5b7",
    cardInk: LIGHT_INK,
    accent: "#0ea5b7",
    verified: false,
    sourceNote: "Distinct deep teal for Tencent Hunyuan.",
  },
  xiaomi: {
    cardBg: "#b83a14",
    cardSpine: "#ff6900",
    cardInk: LIGHT_INK,
    accent: "#ff6900",
    verified: true,
    sourceNote: "Deepened Xiaomi Mi orange for >= 4.5:1 contrast.",
  },
  thinkingmachines: {
    cardBg: "#4f3d58",
    cardSpine: "#b794f4",
    cardInk: LIGHT_INK,
    accent: "#b794f4",
    verified: false,
    sourceNote: "Distinct plum-slate for Thinking Machines.",
  },
  liquid: {
    cardBg: "#a2d8e8",
    cardSpine: "#0284c7",
    cardInk: DARK_INK,
    accent: "#0284c7",
    verified: false,
    sourceNote: "Distinct ice-cyan for Liquid AI.",
  },
  reflection: {
    cardBg: "#94a3b8",
    cardSpine: "#3b82f6",
    cardInk: DARK_INK,
    accent: "#3b82f6",
    verified: false,
    sourceNote: "Distinct cool slate for Reflection AI.",
  },
  openbmb: {
    cardBg: "#1e3a2f",
    cardSpine: "#34d399",
    cardInk: LIGHT_INK,
    accent: "#34d399",
    verified: false,
    sourceNote: "Distinct forest emerald for OpenBMB.",
  },
  inclusionai: {
    cardBg: "#c7d2fe",
    cardSpine: "#4f46e5",
    cardInk: DARK_INK,
    accent: "#4f46e5",
    verified: false,
    sourceNote: "Distinct soft periwinkle for InclusionAI.",
  },
  ai2: {
    cardBg: "#991b3d",
    cardSpine: "#f43f5e",
    cardInk: LIGHT_INK,
    accent: "#f43f5e",
    verified: false,
    sourceNote: "Distinct deep rose for Allen Institute for AI (AI2).",
  },
  "swiss-ai": {
    cardBg: "#b91c1c",
    cardSpine: "#fca5a5",
    cardInk: LIGHT_INK,
    accent: "#dc2626",
    verified: false,
    sourceNote: "Distinct Swiss crimson for Swiss AI Initiative (Apertus).",
  },
  river: {
    cardBg: "#0c4a6e",
    cardSpine: "#38bdf8",
    cardInk: LIGHT_INK,
    accent: "#38bdf8",
    verified: false,
    sourceNote: "Distinct deep river blue for River AI.",
  },
  stepfun: {
    cardBg: "#4c1d95",
    cardSpine: "#a78bfa",
    cardInk: LIGHT_INK,
    accent: "#a78bfa",
    verified: false,
    sourceNote: "Distinct deep violet for StepFun.",
  },
  baidu: {
    cardBg: "#1e40af",
    cardSpine: "#60a5fa",
    cardInk: LIGHT_INK,
    accent: "#4e6ef2",
    verified: false,
    sourceNote: "Distinct royal cobalt for Baidu ERNIE.",
  },
  upstage: {
    cardBg: "#7e22ce",
    cardSpine: "#c084fc",
    cardInk: LIGHT_INK,
    accent: "#a855f7",
    verified: false,
    sourceNote: "Distinct bright purple for Upstage Solar.",
  },
  "bytedance-seed": {
    cardBg: "#166534",
    cardSpine: "#4ade80",
    cardInk: LIGHT_INK,
    accent: "#22c55e",
    verified: false,
    sourceNote: "Distinct botanical green for ByteDance Seed.",
  },
  "prime-intellect": {
    cardBg: "#854d0e",
    cardSpine: "#facc15",
    cardInk: LIGHT_INK,
    accent: "#eab308",
    verified: false,
    sourceNote: "Distinct warm bronze for Prime Intellect.",
  },
  sakana: {
    cardBg: "#be185d",
    cardSpine: "#f472b6",
    cardInk: LIGHT_INK,
    accent: "#ec4899",
    verified: false,
    sourceNote: "Distinct deep sakura magenta for Sakana AI.",
  },
  "ibm-granite": {
    cardBg: "#57534e",
    cardSpine: "#0f62fe",
    cardInk: LIGHT_INK,
    accent: "#0f62fe",
    verified: false,
    sourceNote: "Distinct granite stone gray with IBM blue accent for IBM Granite.",
  },
};

export function getCompanyPalette(slug: string): BrandPalette {
  const known = BRAND_PALETTES[slug];
  if (known) return known;
  return generateBrandPalette(slug);
}
