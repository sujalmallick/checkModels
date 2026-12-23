import { describe, expect, it } from "vitest";
import { computeGridSlotLayout, computeOrbitLayout } from "@/lib/orbit-layout";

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

describe("computeGridSlotLayout", () => {
  it("never overlaps grid cards, hero, or bottom controls across viewports", () => {
    const cases = [
      { w: 375, h: 708, heroBottom: 120 },
      { w: 700, h: 700, heroBottom: 152 },
      { w: 970, h: 700, heroBottom: 156 },
      { w: 1280, h: 724, heroBottom: 156 },
    ];
    for (const c of cases) {
      const m = computeOrbitLayout(c.w, c.h);
      const { slots, scale } = computeGridSlotLayout({
        width: c.w,
        height: c.h,
        cardWidth: m.cardWidth,
        cardHeight: m.cardHeight,
        cols: m.gridCols,
        count: 12,
        heroBottom: c.heroBottom,
      });
      expect(slots).toHaveLength(12);
      const wScaled = m.cardWidth * scale;
      const hScaled = m.cardHeight * scale;

      for (let i = 0; i < slots.length; i++) {
        const a = slots[i]!;
        expect(a.y - hScaled / 2).toBeGreaterThanOrEqual(c.heroBottom + 10);
        expect(a.y + hScaled / 2).toBeLessThanOrEqual(c.h - 60);
        expect(a.x - wScaled / 2).toBeGreaterThanOrEqual(0);
        expect(a.x + wScaled / 2).toBeLessThanOrEqual(c.w);

        for (let j = i + 1; j < slots.length; j++) {
          const b = slots[j]!;
          const overlapX = Math.abs(a.x - b.x) < wScaled - 1;
          const overlapY = Math.abs(a.y - b.y) < hScaled - 1;
          expect(overlapX && overlapY).toBe(false);
        }
      }
    }
  });
});
