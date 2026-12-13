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
  it("keeps all card extents strictly inside container bounds across all viewports", () => {
    const tiltRad = (18 * Math.PI) / 180;
    for (const vp of VIEWPORTS) {
      const m = computeOrbitLayout(vp.w, vp.h);
      const halfW = (m.cardWidth * Math.cos(tiltRad) + m.cardHeight * Math.sin(tiltRad)) / 2;
      const halfH = (m.cardHeight * Math.cos(tiltRad) + m.cardWidth * Math.sin(tiltRad)) / 2;

      expect(m.ringCx - m.ringRx - halfW, `${vp.name} left`).toBeGreaterThanOrEqual(0);
      expect(m.ringCx + m.ringRx + halfW, `${vp.name} right`).toBeLessThanOrEqual(vp.w);
      expect(m.ringCy - m.ringRy - halfH, `${vp.name} top`).toBeGreaterThanOrEqual(0);
      expect(m.ringCy + m.ringRy + halfH, `${vp.name} bottom`).toBeLessThanOrEqual(vp.h);
    }
  });

  it("uses compact landscape mode when width >= height and height < 500", () => {
    const m = computeOrbitLayout(812, 305);
    expect(m.isPortrait).toBe(false);
    expect(m.isCompactLandscape).toBe(true);
    expect(m.heroCompact).toBe(true);
  });

  it("keeps cardWidth >= 108 on portrait mobile so >=12px text fits cleanly", () => {
    const m = computeOrbitLayout(360, 636);
    expect(m.isPortrait).toBe(true);
    expect(m.cardWidth).toBeGreaterThanOrEqual(108);
  });
});
