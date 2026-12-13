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
const HOVER_SCALE = 1.07;
const BOB_PADDING_PX = 6;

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

  let cardWidth: number;
  let cardHeight: number;

  if (isCompactLandscape) {
    cardWidth = clamp(safeH * 0.24, 96, 132);
    cardHeight = cardWidth * 1.24;
  } else if (isPortrait && safeW < 760) {
    cardWidth = clamp(Math.min(safeW * 0.28, safeH * 0.19), 108, 144);
    cardHeight = cardWidth * 1.3;
  } else {
    cardWidth = clamp(Math.min(safeW * 0.128, safeH * 0.23), 130, 210);
    cardHeight = cardWidth * 1.32;
  }

  const cosT = Math.cos(MAX_TILT_RAD);
  const sinT = Math.sin(MAX_TILT_RAD);
  const rotHalfW = ((cardWidth * cosT + cardHeight * sinT) / 2) * HOVER_SCALE + BOB_PADDING_PX;
  const rotHalfH = ((cardHeight * cosT + cardWidth * sinT) / 2) * HOVER_SCALE + BOB_PADDING_PX;

  const padTop = 6;
  const padBottom = isCompactLandscape ? 46 : 56;
  const availH = Math.max(80, safeH - padTop - padBottom);

  const ringCx = safeW / 2;
  const ringCy = padTop + availH / 2;
  const ringRx = Math.max(16, safeW / 2 - rotHalfW - 4);
  const ringRy = Math.max(16, availH / 2 - rotHalfH - 4);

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
