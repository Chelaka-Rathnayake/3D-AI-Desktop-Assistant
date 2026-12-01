import { describe, expect, it } from 'vitest';
import {
  clampPositionToWorkArea,
  computeSettingsCollapsedBounds,
  computeSettingsExpandedBounds,
  getInitialWindowPosition,
  stepHorizontalPosition,
  type Rect,
} from '../electron/bounds';

const WORK_AREA: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const WIN_W = 280;
const WIN_H = 370;

describe('electron/bounds', () => {
  it('places the initial window neatly in the lower-right work area above the taskbar', () => {
    const pos = getInitialWindowPosition(WORK_AREA, WIN_W, WIN_H, 8);
    expect(pos.x).toBe(1920 - 280 - 28);
    expect(pos.y).toBe(1040 - 370 - 8);
  });

  it('clamps coordinates that move past the left or top work area edges', () => {
    const result = clampPositionToWorkArea(-50, -20, WIN_W, WIN_H, WORK_AREA, 8);
    expect(result).toEqual({ x: 8, y: 8, hitEdge: 'left' });
  });

  it('clamps coordinates that move past the right or bottom work area edges', () => {
    const result = clampPositionToWorkArea(2500, 1200, WIN_W, WIN_H, WORK_AREA, 8);
    expect(result).toEqual({
      x: 1920 - 280 - 8,
      y: 1040 - 370 - 8,
      hitEdge: 'right',
    });
  });

  it('reports left edge hit only when moving left and clears it when moving right', () => {
    const hitLeft = stepHorizontalPosition({ x: 10, y: 600 }, -15, WIN_W, WIN_H, WORK_AREA, 8);
    expect(hitLeft).toEqual({ x: 8, y: 600, hitEdge: 'left' });

    const leaveLeft = stepHorizontalPosition({ x: 8, y: 600 }, 10, WIN_W, WIN_H, WORK_AREA, 8);
    expect(leaveLeft).toEqual({ x: 18, y: 600, hitEdge: null });
  });

  it('supports secondary monitors with non-zero work area offsets', () => {
    const secondMonitor: Rect = { x: 1920, y: 0, width: 1366, height: 728 };
    const result = clampPositionToWorkArea(1900, 100, WIN_W, WIN_H, secondMonitor, 8);
    expect(result.x).toBe(1928);
    expect(result.hitEdge).toBe('left');
  });

  it('expands settings to the left when companion is on the right half and restores exact anchor on collapse', () => {
    const start = { x: 1612, y: 662 };
    const expanded = computeSettingsExpandedBounds(start, WIN_W, WIN_H, 304, WORK_AREA, 8);
    expect(expanded.side).toBe('left');
    expect(expanded.width).toBe(WIN_W + 304);
    expect(expanded.x).toBe(1612 - 304);

    const collapsed = computeSettingsCollapsedBounds(
      { x: expanded.x, y: expanded.y },
      WIN_W,
      WIN_H,
      304,
      expanded.side,
      WORK_AREA,
      8,
    );
    expect(collapsed.x).toBe(start.x);
    expect(collapsed.width).toBe(WIN_W);
  });

  it('expands settings to the right when companion is near the left edge of the monitor', () => {
    const nearLeft = { x: 20, y: 662 };
    const expanded = computeSettingsExpandedBounds(nearLeft, WIN_W, WIN_H, 304, WORK_AREA, 8);
    expect(expanded.side).toBe('right');
    expect(expanded.x).toBe(20);
    expect(expanded.width).toBe(WIN_W + 304);
  });
});
