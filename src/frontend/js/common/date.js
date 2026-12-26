// ============================================================================
// DATE AND TIME UTILITIES
// ============================================================================

/**
 * Month name to month number mapping (0-indexed).
 */
const MONTH_MAP = {
    'Jan': 0, 'Feb': 1, 'Mar': 2, 'Apr': 3,
    'May': 4, 'Jun': 5, 'Jul': 6, 'Aug': 7,
    'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dec': 11
};

/**
 * Parse forecast date string to a Date object.
 * Format: "Tue 28 Oct 2025 14:00"
 * @param {string} dateStr - Date string in forecast format
 * @returns {Date} Parsed date or current date if parsing fails
 */
export function parseForecastDate(dateStr) {
    if (!dateStr) return new Date();

    try {
        const parts = dateStr.trim().split(/\s+/);
        if (parts.length >= 5) {
            const dayOfMonth = parseInt(parts[1]);
            const monthName = parts[2];
            const year = parseInt(parts[3]);
            const timeParts = parts[4].split(':');
            const hours = parseInt(timeParts[0]);
            const minutes = parseInt(timeParts[1]);

            const monthNumber = MONTH_MAP[monthName];
            if (monthNumber !== undefined) {
                const parsed = new Date(year, monthNumber, dayOfMonth, hours, minutes);
                if (!isNaN(parsed.getTime())) {
                    return parsed;
                }
            }
        }
    } catch (error) {
        console.warn('Error parsing forecast date:', dateStr, error);
    }

    return new Date();
}

/**
 * Find the forecast entry closest to the current time.
 * @param {Array} forecastData - Array of forecast objects with 'date' property
 * @returns {Object|null} The forecast closest to now, or null if array is empty
 */
export function findClosestForecast(forecastData) {
    if (!Array.isArray(forecastData) || forecastData.length === 0) {
        return null;
    }

    const now = new Date();
    let closestForecast = forecastData[0];
    let minDiff = Math.abs(parseForecastDate(forecastData[0].date) - now);

    for (let i = 1; i < forecastData.length; i++) {
        const forecastTime = parseForecastDate(forecastData[i].date);
        const diff = Math.abs(forecastTime - now);
        if (diff < minDiff) {
            minDiff = diff;
            closestForecast = forecastData[i];
        }
    }

    return closestForecast;
}

/**
 * Format time string from date (extracts HH:MM part).
 * @param {string} dateStr - Date string in forecast format
 * @returns {string} Time portion (HH:MM) or empty string
 */
export function formatTime(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split(' ');
    if (parts.length >= 5) {
        return parts[4]; // HH:MM
    }
    return dateStr;
}

/**
 * Format an ISO-8601 instant as a local date and time.
 *
 * The server sends instants (the AI analysis generation time, for one) rather
 * than formatted dates, because it runs in one time zone and is read in several -
 * so the browser, which knows which one it is in, does the formatting.
 *
 * @param {string} isoTimestamp - ISO-8601 instant, e.g. "2025-01-01T12:00:00Z"
 * @param {string} locale - BCP 47 locale tag, e.g. "pl-PL"
 * @returns {string} Localised date and time, or empty string when unparseable
 */
export function formatInstant(isoTimestamp, locale) {
    if (!isoTimestamp) return '';

    const parsed = new Date(isoTimestamp);
    if (isNaN(parsed.getTime())) return '';

    return parsed.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

// Zones the server may stamp its times in: UTC in production, Warsaw when run locally
const ZONE_OFFSETS = {UTC: 'Z', GMT: 'Z', Z: 'Z', CET: '+01:00', CEST: '+02:00'};

/**
 * How long ago a server timestamp was, e.g. "2h ago".
 * Format: "2026-12-26 10:47:08 UTC"
 * @param {string} timestamp - Timestamp in the format above
 * @param {string} locale - BCP 47 locale tag, e.g. "pl"
 * @returns {string} Relative time, or the timestamp as it came when unparseable
 */
export function formatRelative(timestamp, locale) {
    const match = (timestamp || '').trim().match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (\w+)$/);
    const offset = match && ZONE_OFFSETS[match[3]];
    if (!offset) return timestamp || '';

    const minutes = Math.max(0, Math.round((Date.now() - new Date(`${match[1]}T${match[2]}${offset}`)) / 60000));
    const format = new Intl.RelativeTimeFormat(locale, {numeric: 'always', style: 'narrow'});
    if (minutes < 60) return format.format(-minutes, 'minute');
    if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), 'hour');
    return format.format(-Math.round(minutes / 1440), 'day');
}

/**
 * Check if current conditions date is stale (>= 60 minutes old).
 * Supports multiple date formats from different weather stations.
 * @param {string} dateStr - Date string from weather station
 * @returns {boolean} True if outdated or invalid date, false if current
 */
export function isConditionsOutdated(dateStr) {
    if (!dateStr) return true;
    const trimmed = dateStr.trim();
    let parsed = null;

    // Try yyyy-MM-dd HH:mm:ss or yyyy-MM-dd HH:mm
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (isoMatch) {
        parsed = new Date(
            parseInt(isoMatch[1]), parseInt(isoMatch[2]) - 1, parseInt(isoMatch[3]),
            parseInt(isoMatch[4]), parseInt(isoMatch[5]), parseInt(isoMatch[6] || '0')
        );
    }

    // Try dd.MM.yyyy HH:mm
    if (!parsed) {
        const dotMatch = trimmed.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})$/);
        if (dotMatch) {
            parsed = new Date(
                parseInt(dotMatch[3]), parseInt(dotMatch[2]) - 1, parseInt(dotMatch[1]),
                parseInt(dotMatch[4]), parseInt(dotMatch[5])
            );
        }
    }

    // Try dd/MM/yy HH:mm:ss (Kadyny stations format)
    if (!parsed) {
        const slashMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
        if (slashMatch) {
            const year = 2000 + parseInt(slashMatch[3]);
            parsed = new Date(
                year, parseInt(slashMatch[2]) - 1, parseInt(slashMatch[1]),
                parseInt(slashMatch[4]), parseInt(slashMatch[5]), parseInt(slashMatch[6])
            );
        }
    }

    if (!parsed || isNaN(parsed.getTime())) return true;

    const now = new Date();
    const diffMinutes = (now - parsed) / (1000 * 60);
    return diffMinutes >= 60;
}
