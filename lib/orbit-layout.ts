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
    ? Math.min(safeW * 0.27, 120)
    : Math.min(Math.max(safeW * 0.122, 126), 196);
  const cardHeight = cardWidth * 1.45;

  const padBottom = isCompactLandscape ? 46 : 56;
  const ringCx = safeW / 2;
  const ringCy = safeH * (narrow ? 0.48 : 0.51);
  const ringRx = narrow ? safeW * 0.45 : safeW * 0.43;
  const ringRy = narrow ? safeH * 0.41 : safeH * 0.44;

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

export interface GridLayoutParams {
  width: number;
  height: number;
  cardWidth: number;
  cardHeight: number;
  cols: number;
  count: number;
  heroBottom: number;
}

export interface GridSlot {
  x: number;
  y: number;
  scale: number;
}

/**
 * Pure slot geometry for Grid mode: keeps every card separated inside its own
 * cell strictly below the top-docked hero and above the bottom switcher pill.
 */
export function computeGridSlotLayout(
  params: GridLayoutParams,
): { slots: GridSlot[]; scale: number } {
  const { width, height, cardWidth, cardHeight, cols, count, heroBottom } = params;
  const n = Math.max(count, 1);
  const effectiveCols = Math.max(1, Math.min(cols, n));
  const rows = Math.ceil(n / effectiveCols);
  const padX = width < 640 ? 14 : 24;
  const topSafe = Math.max(heroBottom + 14, width < 640 ? 124 : 152);
  const bottomSafe = 74;
  const availH = Math.max(120, height - topSafe - bottomSafe);
  const maxGridW = Math.min(width - padX * 2, effectiveCols * cardWidth * 1.15);
  const cellW = maxGridW / effectiveCols;
  const cellH = availH / rows;
  const startX = (width - maxGridW) / 2;

  const scale = clamp(
    Math.min((cellW * 0.88) / cardWidth, (cellH * 0.88) / cardHeight),
    0.35,
    0.82,
  );

  const slots: GridSlot[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % effectiveCols;
    const row = Math.floor(i / effectiveCols);
    slots.push({
      x: startX + col * cellW + cellW / 2,
      y: topSafe + row * cellH + cellH / 2,
      scale,
    });
  }
  return { slots, scale };
}
