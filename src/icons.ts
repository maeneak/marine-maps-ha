// Inner SVG markup for a 24x24 viewBox, drawn with the current colour as stroke.
// Fixed strings only: these are inserted as raw SVG.

export const ICON_PLUS = '<path d="M12 5v14M5 12h14"/>';
export const ICON_MINUS = '<path d="M5 12h14"/>';
export const ICON_FOLLOW =
  '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>';
export const ICON_FIT = '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>';
export const ICON_LAYERS = '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>';
/** Compass needle; the filled half points north. */
export const ICON_COMPASS = '<path d="M12 2.5l4 9.5H8z" fill="currentColor"/><path d="M8 12l4 9.5 4-9.5"/>';
export const ICON_CLOSE = '<path d="M6 6l12 12M18 6L6 18"/>';
export const ICON_INFO =
  '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r="0.6" fill="currentColor"/>';
