// ============================================================================
// SPOT DESCRIPTIONS
// What a spot is like, in the language on screen. A spot carries its English
// and Polish texts; the other languages are fetched for one spot at a time.
// ============================================================================

import * as api from './api.js';

// Descriptions fetched so far, by language and spot
const fetched = new Map();

const key = (wgId, language) => `${language}/${wgId}`;

/**
 * Fetch the spot's description unless the spot itself carries it or it is already here.
 * Never fails: without it the reader gets the English one.
 * @param {string|number} wgId
 * @param {string} language - code from languages.js
 * @returns {Promise<boolean>} true when a new description arrived
 */
export async function load(wgId, language) {
    if (language === 'en' || language === 'pl' || fetched.has(key(wgId, language))) {
        return false;
    }
    try {
        fetched.set(key(wgId, language), await api.fetchSpotInfo(wgId, language));
        return true;
    } catch (error) {
        console.error(`Error fetching the ${language} spot description:`, error);
        return false;
    }
}

/**
 * @param {Object} spot
 * @param {string} language - code from languages.js
 * @returns {Object|undefined} the description, in English until the asked one is loaded
 */
export function get(spot, language) {
    if (language === 'pl') {
        return spot.spotInfoPL || spot.spotInfo;
    }
    return fetched.get(key(spot.wgId, language)) || spot.spotInfo;
}
