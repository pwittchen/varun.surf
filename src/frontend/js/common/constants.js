// ============================================================================
// SHARED CONSTANTS
// ============================================================================

// Refresh Intervals (in milliseconds)
export const AUTO_REFRESH_INTERVAL = 60 * 1000;      // 1 minute
export const FORECAST_POLL_INTERVAL = 5000;          // 5 seconds
export const FORECAST_TIMEOUT_MS = 30000;            // 30 seconds
export const BACKGROUND_REFRESH_INTERVAL = 60000;    // 1 minute
// How often the main page asks how far the server's forecast sweep got. The sweep
// runs for minutes and publishes spot by spot, so the count moves the whole time.
export const FORECAST_PROGRESS_POLL_INTERVAL = 5000; // 5 seconds

// Theme switch glyphs, swapped in place when the theme changes (the button
// shows the theme it switches to)
export const THEME_ICON_SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>';
export const THEME_ICON_MOON = '<path d="M20.99 12.49a9 9 0 1 1-9.48-9.48c.4-.02.62.46.4.8a6 6 0 0 0 8.27 8.27c.35-.21.83 0 .81.41z"/>';
