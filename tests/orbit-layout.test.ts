import { describe, expect, it } from "vitest";
import { computeOrbitLayout } from "@/lib/orbit-layout";

const VIEWPORTS = [
  { name: "portrait-320x480", w: 320, h: 480 },
  { name: "portrait-360x636", w: 360, h: 636 },
  { name: "portrait-375x708", w: 375, h: 708 },
  { name: "portrait-430x828", w: 430, h: 828 },
  { name: "landscape-568x250", w: 568, h: 250 },
  { name: "landscape-812x305", w: 812, h: 305 },
  { name: "tablet-768x948", w: 768, h: 948 },
  { name: "desktop-1280x724", w: 1280, h: 724 },
  { name: "desktop-1920x1004", w: 1920, h: 1004 },
];

describe("computeOrbitLayout", () => {
  it("uses the original card size and outer ring radii across all viewports", () => {
    for (const vp of VIEWPORTS) {
      const m = computeOrbitLayout(vp.w, vp.h);
      expect(m.cardWidth).toBeGreaterThanOrEqual(80);
      expect(m.cardHeight).toBeCloseTo(m.cardWidth * 1.45, 2);
      expect(m.ringRx).toBeGreaterThan(0);
      expect(m.ringRy).toBeGreaterThan(0);
      expect(m.ringCx).toBe(vp.w / 2);
    }
  });

  it("uses compact landscape mode when width >= height and height < 500", () => {
    const m = computeOrbitLayout(812, 305);
    expect(m.isPortrait).toBe(false);
    expect(m.isCompactLandscape).toBe(true);
    expect(m.heroCompact).toBe(true);
  });

  it("keeps original mobile card sizing on portrait screens", () => {
    const m = computeOrbitLayout(360, 636);
    expect(m.isPortrait).toBe(true);
    expect(m.cardWidth).toBeCloseTo(97.2, 2);
  });
});
