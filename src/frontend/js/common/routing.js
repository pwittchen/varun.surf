// ============================================================================
// URL ROUTING UTILITIES
// Common routing functions used across all frontend pages
// ============================================================================

// ============================================================================
// URL NORMALIZATION
// ============================================================================

/**
 * Convert country name to URL-safe format: lowercase, no spaces or special chars
 * @param {string} country - Country name to normalize
 * @returns {string} URL-safe country name
 */
export function normalizeCountryForUrl(country) {
    return country.toLowerCase()
        .replace(/\s+/g, '')
        .replace(/[^a-z]/g, '');
}

// ============================================================================
// URL EXTRACTION
// ============================================================================

/**
 * Build the address of the articles, or of one of them, in a language. English carries none
 * in its address; ArticleUrls builds the same ones on the server.
 * @param {string} language - Language code, e.g. "pt-BR"
 * @param {string} [slug] - Article slug, the list of articles without it
 * @returns {string} e.g. "/articles" or "/pl/article/best-kitesurfing-spots-in-poland"
 */
export function buildArticlesUrl(language, slug = '') {
    const prefix = language === 'en' ? '' : `/${language.toLowerCase()}`;
    return slug ? `${prefix}/article/${slug}` : `${prefix}/articles`;
}

/**
 * Get the current URL pathname
 * @returns {string} Current pathname
 */
export function getCurrentPath() {
    return window.location.pathname;
}

/**
 * Extract country from the URL pattern: /country/{countryName}
 * @returns {string|null} Country name from URL or null if not present
 */
export function getCountryFromUrl() {
    const pathParts = window.location.pathname.split('/');
    const countryIndex = pathParts.indexOf('country');
    if (countryIndex !== -1 && pathParts.length > countryIndex + 1) {
        return pathParts[countryIndex + 1];
    }
    return null;
}

/**
 * Get the ID of the spot the current page shows: /spot/{slug} or /spot/{slug}/tv.
 * The URL names the spot by its slug, so the ID comes from the meta tag the server
 * puts on the page (SeoService); the URL is what is left for a page without one.
 * @returns {string|null} Spot ID or null if not present
 */
export function getSpotIdFromUrl() {
    const spotIdMeta = document.querySelector('meta[name="spot-id"]');
    if (spotIdMeta && spotIdMeta.content) {
        return spotIdMeta.content;
    }
    const pathParts = window.location.pathname.split('/');
    const spotIndex = pathParts.indexOf('spot');
    if (spotIndex !== -1 && pathParts.length > spotIndex + 1) {
        return pathParts[spotIndex + 1];
    }
    return null;
}

// ============================================================================
// URL CHECKS
// ============================================================================

/**
 * Check if the current URL is /starred
 * @returns {boolean} True if on starred page
 */
export function isStarredUrl() {
    return window.location.pathname === '/starred';
}

/**
 * Check if the current URL is /map
 * @returns {boolean} True if on map page
 */
export function isMapUrl() {
    return window.location.pathname === '/map';
}

/**
 * Check if the current URL is /globe
 * @returns {boolean} True if on globe page
 */
export function isGlobeUrl() {
    return window.location.pathname === '/globe';
}

// ============================================================================
// NAVIGATION
// ============================================================================

/**
 * Navigate to the home page
 */
export function navigateToHome() {
    window.location.href = '/';
}

/**
 * Navigate to country page
 * @param {string} country - Country name (will be normalized for URL)
 */
export function navigateToCountry(country) {
    const normalizedCountry = normalizeCountryForUrl(country);
    window.location.href = `/country/${normalizedCountry}`;
}

/**
 * Navigate to spot page
 * @param {{slug?: string, wgId: number}} spot - Spot
 */
export function navigateToSpot(spot) {
    window.location.href = buildSpotUrl(spot);
}

// ============================================================================
// HISTORY API
// ============================================================================

/**
 * Update browser URL for country filter without page reload
 * @param {string} country - Country name or 'all'
 */
export function pushCountryUrl(country) {
    if (country === 'all') {
        window.history.pushState({country: 'all'}, '', '/');
    } else {
        const normalizedCountry = normalizeCountryForUrl(country);
        window.history.pushState({country: country}, '', `/country/${normalizedCountry}`);
    }
}

/**
 * Update browser URL to /starred without a page reload
 */
export function pushStarredUrl() {
    window.history.pushState({starred: true}, '', '/starred');
}

/**
 * Update browser URL to /map without a page reload
 */
export function pushMapUrl() {
    window.history.pushState({map: true}, '', '/map');
}

/**
 * Update browser URL to /globe without a page reload
 */
export function pushGlobeUrl() {
    window.history.pushState({globe: true}, '', '/globe');
}

/**
 * Update browser URL without a page reload (generic)
 * @param {string} url - URL to push
 * @param {object} state - State object for history
 */
export function pushUrl(url, state = {}) {
    window.history.pushState(state, '', url);
}

// ============================================================================
// URL BUILDING
// ============================================================================

/**
 * Build country URL path
 * @param {string} country - Country name or 'all'
 * @returns {string} URL path
 */
export function buildCountryUrl(country) {
    if (country === 'all') {
        return '/';
    }
    return `/country/${normalizeCountryForUrl(country)}`;
}

/**
 * Build spot URL path, readable when the spot has a slug
 * @param {{slug?: string, wgId: number}} spot - Spot
 * @returns {string} URL path
 */
export function buildSpotUrl(spot) {
    return `/spot/${spot.slug || spot.wgId}`;
}

/**
 * Build spot TV URL path
 * @param {{slug?: string, wgId: number}} spot - Spot
 * @returns {string} URL path
 */
export function buildSpotTvUrl(spot) {
    return `${buildSpotUrl(spot)}/tv`;
}

/**
 * Get the base URL (origin) of the current page
 * @returns {string} Base URL
 */
export function getBaseUrl() {
    try {
        return window.location.origin.replace(/\/$/, '');
    } catch (e) {
        return 'https://varun.surf';
    }
}

// ============================================================================
// PAGE UTILITIES
// ============================================================================

/**
 * Reload the current page
 */
export function reloadPage() {
    window.location.reload();
}
