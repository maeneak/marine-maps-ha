/**
 * How big the card is.
 *
 * In a sections dashboard the card sits in a grid of 56 px rows with 8 px gaps. A height in pixels is turned
 * into whole rows so the card lines up with its neighbours and the Layout tab shows its size; a CSS height
 * such as `60vh` asks for "auto" rows and keeps that height. A size set in the Layout tab wins over both.
 * Elsewhere (masonry, sidebar) the height is used as it is.
 */

export const DEFAULT_HEIGHT = 420;
export const MIN_ROWS = 4;
const ROW_HEIGHT = 56;
const ROW_GAP = 8;
/** Room the card title takes above the map. */
const TITLE_HEIGHT = 72;

export type Rows = number | 'auto';

/** The height in pixels, when it is given in pixels (a number, "500" or "500px"). */
export function heightPx(height: number | string | undefined): number | undefined {
  if (typeof height === 'number') return Number.isFinite(height) && height > 0 ? height : undefined;
  const match = typeof height === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/i.exec(height) : null;
  return match ? Number(match[1]) : undefined;
}

/** The map's CSS height outside a sized grid cell. */
export function cssHeight(height: number | string | undefined): string {
  const px = heightPx(height);
  if (px !== undefined) return `${px}px`;
  return typeof height === 'string' && height.trim() ? height.trim() : `${DEFAULT_HEIGHT}px`;
}

/** The rows the card asks a sections grid for. */
export function gridRows(height: number | string | undefined, title: boolean): Rows {
  const px = height === undefined ? DEFAULT_HEIGHT : heightPx(height);
  if (px === undefined) return 'auto';
  const total = px + (title ? TITLE_HEIGHT : 0);
  return Math.max(MIN_ROWS, Math.ceil((total + ROW_GAP) / (ROW_HEIGHT + ROW_GAP)));
}

/**
 * Whether the map fills a cell sized by its container (a panel view, or grid rows given as a number)
 * rather than taking its own height.
 */
export function fillsCell(layout: string | undefined, rows: Rows | undefined): boolean {
  if (layout === 'panel') return true;
  return layout === 'grid' && typeof rows === 'number';
}
