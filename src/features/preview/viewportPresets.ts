import type { ViewportPreset, ZoomPercent } from '../../types/studio';

export const VIEWPORT_PRESETS: readonly ViewportPreset[] = [1280, 1366, 1440, 1920];

export const ZOOM_LEVELS: readonly ZoomPercent[] = [25, 50, 75, 100];

export const DESKTOP_STAGE_BASE_HEIGHT = 2160;

export const SCROLL_STEP_PX = 240;

export function calculateFitScale(
  containerWidth: number,
  viewportWidth: ViewportPreset,
): number {
  if (containerWidth <= 0 || viewportWidth <= 0) {
    return 0.25;
  }
  const availableWidth = Math.max(containerWidth - 16, 160);
  const rawScale = availableWidth / viewportWidth;
  return Math.min(Math.max(rawScale, 0.12), 1);
}

export function clampPercent(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(Math.max(Math.round(value), 0), 100);
}

export function formatScalePercent(scale: number): number {
  return Math.round(scale * 100);
}
