export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export type EdgeHit = 'left' | 'right' | null;

export interface ClampedMoveResult {
  x: number;
  y: number;
  hitEdge: EdgeHit;
}

/**
 * Computes the default spawn coordinates in the lower-right corner of the
 * usable desktop work area (just above the Windows taskbar).
 */
export function getInitialWindowPosition(
  workArea: Rect,
  windowWidth: number,
  windowHeight: number,
  edgeMarginPx: number = 8,
): Point {
  const targetX = workArea.x + workArea.width - windowWidth - Math.max(edgeMarginPx, 28);
  const targetY = workArea.y + workArea.height - windowHeight - edgeMarginPx;

  return clampPositionToWorkArea(
    targetX,
    targetY,
    windowWidth,
    windowHeight,
    workArea,
    edgeMarginPx,
  );
}

/**
 * Clamps a window's top-left coordinates strictly inside the usable desktop work area.
 */
export function clampPositionToWorkArea(
  x: number,
  y: number,
  windowWidth: number,
  windowHeight: number,
  workArea: Rect,
  edgeMarginPx: number = 0,
): ClampedMoveResult {
  const minX = workArea.x + edgeMarginPx;
  const maxX = Math.max(minX, workArea.x + workArea.width - windowWidth - edgeMarginPx);
  const minY = workArea.y + edgeMarginPx;
  const maxY = Math.max(minY, workArea.y + workArea.height - windowHeight - edgeMarginPx);

  let clampedX = Math.round(x);
  let hitEdge: EdgeHit = null;

  if (clampedX <= minX) {
    clampedX = Math.round(minX);
    hitEdge = 'left';
  } else if (clampedX >= maxX) {
    clampedX = Math.round(maxX);
    hitEdge = 'right';
  }

  const clampedY = Math.round(Math.min(maxY, Math.max(minY, y)));

  return {
    x: clampedX,
    y: clampedY,
    hitEdge,
  };
}

/**
 * Advances a window horizontally by `deltaX` pixels and reports if it reached
 * the left or right boundary of the usable desktop work area.
 */
export function stepHorizontalPosition(
  current: Point,
  deltaX: number,
  windowWidth: number,
  windowHeight: number,
  workArea: Rect,
  edgeMarginPx: number = 0,
): ClampedMoveResult {
  const nextX = current.x + deltaX;
  const result = clampPositionToWorkArea(
    nextX,
    current.y,
    windowWidth,
    windowHeight,
    workArea,
    edgeMarginPx,
  );

  // Only report an edge hit if the movement was heading toward that edge.
  if (result.hitEdge === 'left' && deltaX > 0) {
    return { ...result, hitEdge: null };
  }
  if (result.hitEdge === 'right' && deltaX < 0) {
    return { ...result, hitEdge: null };
  }

  return result;
}

export type SettingsPanelSide = 'left' | 'right';

export interface ExpandedBoundsResult {
  x: number;
  y: number;
  width: number;
  height: number;
  side: SettingsPanelSide;
}

/**
 * Expands the overlay window horizontally to place the Character Settings panel
 * cleanly beside the companion without moving the companion on screen.
 */
export function computeSettingsExpandedBounds(
  current: Point,
  baseWidth: number,
  windowHeight: number,
  extraWidth: number,
  workArea: Rect,
  edgeMarginPx: number = 8,
): ExpandedBoundsResult {
  const expandedWidth = baseWidth + extraWidth;
  const minX = workArea.x + edgeMarginPx;
  const hasRoomOnLeft = current.x - extraWidth >= minX;

  const side: SettingsPanelSide = hasRoomOnLeft ? 'left' : 'right';
  const desiredX = side === 'left' ? current.x - extraWidth : current.x;

  const clamped = clampPositionToWorkArea(
    desiredX,
    current.y,
    expandedWidth,
    windowHeight,
    workArea,
    edgeMarginPx,
  );

  return {
    x: clamped.x,
    y: clamped.y,
    width: expandedWidth,
    height: windowHeight,
    side,
  };
}

/**
 * Collapses the overlay window back to its compact base width while keeping
 * the companion anchored in the same desktop spot.
 */
export function computeSettingsCollapsedBounds(
  current: Point,
  baseWidth: number,
  windowHeight: number,
  extraWidth: number,
  side: SettingsPanelSide,
  workArea: Rect,
  edgeMarginPx: number = 8,
): Rect {
  const desiredX = side === 'left' ? current.x + extraWidth : current.x;
  const clamped = clampPositionToWorkArea(
    desiredX,
    current.y,
    baseWidth,
    windowHeight,
    workArea,
    edgeMarginPx,
  );

  return {
    x: clamped.x,
    y: clamped.y,
    width: baseWidth,
    height: windowHeight,
  };
}
