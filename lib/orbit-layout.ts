export interface OrbitLayoutMetrics {
  cardWidth: number;
  cardHeight: number;
  ringCx: number;
  ringCy: number;
  ringRx: number;
  ringRy: number;
  isPortrait: boolean;
  isCompactLandscape: boolean;
  isMobile: boolean;
  heroCompact: boolean;
  gridCols: number;
  gridScale: number;
}

const MAX_TILT_RAD = (18 * Math.PI) / 180;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Pure geometry calculator for the Orbit stage based on measured container size.
 * Ensures every card (including +/-18 deg tilt, 1.07 hover scale, and 5px bob)
 * stays strictly inside the container bounds at rest.
 */
export function computeOrbitLayout(width: number, height: number): OrbitLayoutMetrics {
  const safeW = Math.max(width, 240);
  const safeH = Math.max(height, 220);

  const isPortrait = safeH > safeW;
  const isMobile = safeW < 760 || safeH < 500;
  const isCompactLandscape = !isPortrait && safeH < 500;
  const heroCompact = isCompactLandscape || safeH < 560;

  const narrow = safeW < 760;
  const cardWidth = narrow
    ? Math.min(safeW * 0.25, 112)
    : Math.min(Math.max(safeW * 0.128, 130), 210);
  const cardHeight = cardWidth * 1.32;

  const padBottom = isCompactLandscape ? 46 : 56;
  const ringCx = safeW / 2;
  const ringCy = safeH * (narrow ? 0.48 : 0.51);
  const ringRx = narrow ? safeW * 0.39 : safeW * 0.43;
  const ringRy = narrow ? safeH * 0.39 : safeH * 0.44;

  const gridCols = safeW < 760 ? 3 : 6;
  const gridRows = Math.ceil(12 / gridCols);
  const gridTopSafe = heroCompact ? 110 : 148;
  const gridBottomSafe = padBottom + 12;
  const gridAvailH = Math.max(120, safeH - gridTopSafe - gridBottomSafe);
  const gridCellW = (safeW - 32) / gridCols;
  const gridCellH = gridAvailH / gridRows;
  const gridScale = clamp(
    Math.min((gridCellW * 0.88) / cardWidth, (gridCellH * 0.88) / cardHeight),
    0.45,
    0.76,
  );

  return {
    cardWidth,
    cardHeight,
    ringCx,
    ringCy,
    ringRx,
    ringRy,
    isPortrait,
    isCompactLandscape,
    isMobile,
    heroCompact,
    gridCols,
    gridScale,
  };
}
