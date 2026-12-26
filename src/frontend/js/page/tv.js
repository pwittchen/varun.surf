import * as flags from '../common/flags.js';
import * as translations from '../common/translations.js';
import * as weather from '../common/weather.js';
import * as constants from '../common/constants.js';
import * as date from '../common/date.js';
import * as api from '../common/api.js';
import * as routing from '../common/routing.js';
import * as state from '../common/state.js';

// ============================================================================
// GLOBAL STATE
// ============================================================================

let currentSpot = null;
let currentSpotId = null;
let refreshIntervalId = null;
let currentLanguage = 'en';

// ============================================================================
// TRANSLATION FUNCTIONS
// ============================================================================

function t(key) {
    return translations.translations[currentLanguage]?.[key] || key;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function filterFutureForecasts(forecasts) {
    const now = new Date();
    const currentHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), 0, 0);

    return forecasts.filter(forecast => {
        const forecastDate = date.parseForecastDate(forecast.date);
        return forecastDate >= currentHour;
    });
}

// ============================================================================
// DISPLAY FUNCTIONS
// ============================================================================

function displaySpot(spot) {
    currentSpot = spot;

    // Update header
    const spotName = document.getElementById('tvSpotName');
    const spotCountry = document.getElementById('tvSpotCountry');
    const providerText = document.getElementById('tvProviderText');

    if (spotName) {
        spotName.textContent = spot.name;
    }
    if (spotCountry) {
        const countryFlag = flags.getCountryFlag(spot.country);
        const countryName = t(spot.country.replace(/\s+/g, '')) || spot.country;
        spotCountry.textContent = `${countryFlag} ${countryName}`;
    }
    if (providerText) {
        providerText.textContent = t('tvProviderLabel');
    }

    // Update title
    document.title = `${spot.name} - TV View - VARUN.SURF`;

    // Get forecast data
    const forecastData = (spot.forecastHourly && spot.forecastHourly.length > 0)
        ? spot.forecastHourly
        : (spot.forecast || []);

    // Determine current conditions
    let conditionsData = null;
    let conditionsLabel = '';
    let isRealTime = false;

    if (spot.currentConditions && spot.currentConditions.wind !== undefined) {
        conditionsData = {
            wind: spot.currentConditions.wind,
            gusts: spot.currentConditions.gusts,
            direction: spot.currentConditions.direction,
            temp: spot.currentConditions.temp,
            precipitation: null // A station does not report it
        };
        conditionsLabel = t('tvCurrentConditionsLive');
        isRealTime = true;
    } else if (forecastData && forecastData.length > 0) {
        const nearestForecast = date.findClosestForecast(forecastData);
        if (nearestForecast) {
            conditionsData = {
                wind: nearestForecast.wind,
                gusts: nearestForecast.gusts,
                direction: nearestForecast.direction,
                temp: nearestForecast.temp,
                precipitation: nearestForecast.precipitation || 0
            };
            conditionsLabel = t('tvCurrentConditionsEstimated');
            isRealTime = false;
        }
    }

    // Build content HTML
    let contentHtml = '';

    // Current conditions section
    if (conditionsData) {
        const cell = (label, value) => `
                    <div class="tv-condition-item">
                        <div class="tv-condition-label">${label}</div>
                        <div class="tv-condition-value">${value}</div>
                    </div>`;

        // Coloured by the gusts, the way the readout on a spot card is
        contentHtml += `
            <div class="tv-current-conditions">
                <div class="tv-wind-main">
                    <div class="tv-wind-speed ${weather.getWindClass(conditionsData.gusts)}">${conditionsData.wind}–${conditionsData.gusts}<span class="tv-unit">kts</span></div>
                    <div class="tv-conditions-label${isRealTime ? ' live' : ''}">${conditionsLabel}</div>
                </div>
                <div class="tv-conditions-grid">
                    ${cell(t('directionLabel'), `${weather.getWindArrow(conditionsData.direction)} ${conditionsData.direction}`)}
                    ${cell(t('tempLabel'), `${conditionsData.temp}°C`)}
                    ${conditionsData.precipitation === null ? '' : cell(t('precipitationLabel'), `${conditionsData.precipitation} mm`)}
                </div>
            </div>
        `;
    }

    // Forecast section
    if (forecastData && forecastData.length > 0) {
        const futureForecasts = filterFutureForecasts(forecastData);
        const limitedForecasts = futureForecasts.slice(0, 7); // Show next 7 hours

        if (limitedForecasts.length > 0) {
            const row = (label, className, toCell) => `
                        <tr class="${className}">
                            <th scope="row">${label}</th>
                            ${limitedForecasts.map(toCell).join('')}
                        </tr>`;
            const windCell = value => `<td class="${weather.getWindClass(value)}">${value}</td>`;
            const unit = '<span class="tv-unit">kts</span>';

            contentHtml += `
                <div class="tv-forecast-section">
                    <table class="tv-forecast-table">
                        <thead>
                        <tr>
                            <th></th>
                            ${limitedForecasts.map(forecast => `<th scope="col">${date.formatTime(forecast.date)}</th>`).join('')}
                        </tr>
                        </thead>
                        <tbody>
                        ${row(`${t('windLabel')} ${unit}`, 'tv-row-wind', forecast => windCell(forecast.wind))}
                        ${row(`${t('gustsLabel')} ${unit}`, 'tv-row-gusts', forecast => windCell(forecast.gusts))}
                        ${row(t('directionLabel'), 'tv-row-quiet', forecast => `<td>${weather.getWindArrow(forecast.direction)} ${forecast.direction}</td>`)}
                        ${row(t('tempLabel'), 'tv-row-quiet', forecast => `<td>${forecast.temp}°C</td>`)}
                        </tbody>
                    </table>
                </div>
            `;
        }
    }

    // Update content
    const tvContent = document.getElementById('tvContent');
    if (tvContent) {
        tvContent.innerHTML = contentHtml;
    }
}

function displayError(message) {
    const tvContent = document.getElementById('tvContent');
    if (tvContent) {
        tvContent.innerHTML = `<div class="tv-error">${message}</div>`;
    }
}

// ============================================================================
// THEME MANAGEMENT
// ============================================================================

function initTheme() {
    const savedTheme = state.getTheme(true); // isTvMode = true
    const themeToggle = document.getElementById('tvThemeToggle');
    const themeIcon = document.getElementById('tvThemeIcon');

    function updateThemeUI(theme) {
        state.applyTheme(theme);
        if (theme === 'light') {
            themeIcon.innerHTML = constants.THEME_ICON_SUN;
        } else {
            themeIcon.innerHTML = constants.THEME_ICON_MOON;
        }
        state.setTheme(theme, true); // isTvMode = true
    }

    // Set initial theme
    updateThemeUI(savedTheme);

    // Theme toggle event
    if (themeToggle) {
        themeToggle.addEventListener('click', () => {
            const currentThemeValue = state.getCurrentTheme();
            const newTheme = currentThemeValue === 'dark' ? 'light' : 'dark';
            updateThemeUI(newTheme);
        });
    }
}

// ============================================================================
// LANGUAGE MANAGEMENT
// ============================================================================

function initLanguage() {
    const savedLang = state.getLanguage(true); // isTvMode = true
    const languageToggle = document.getElementById('tvLanguageToggle');
    const langCode = document.getElementById('tvLangCode');

    function updateLanguageUI(lang) {
        currentLanguage = lang;

        if (langCode) {
            langCode.textContent = lang.toUpperCase();
        }

        // Re-render the current spot with new language
        if (currentSpot) {
            displaySpot(currentSpot);
        }
    }

    // Set initial language
    updateLanguageUI(savedLang);

    // Language toggle event
    if (languageToggle) {
        languageToggle.addEventListener('click', () => {
            const newLang = currentLanguage === 'en' ? 'pl' : 'en';
            state.setLanguage(newLang, true); // isTvMode = true
            updateLanguageUI(newLang);
        });
    }
}

// ============================================================================
// AUTO REFRESH
// ============================================================================

function startAutoRefresh(spotId) {
    if (refreshIntervalId || !spotId) {
        return;
    }

    refreshIntervalId = setInterval(async () => {
        try {
            const latestSpot = await api.fetchSpot(spotId);
            displaySpot(latestSpot);
        } catch (error) {
            console.warn('Auto refresh failed:', error);
        }
    }, constants.AUTO_REFRESH_INTERVAL);
}

function stopAutoRefresh() {
    if (refreshIntervalId) {
        clearInterval(refreshIntervalId);
        refreshIntervalId = null;
    }
}

// ============================================================================
// INITIALIZATION
// ============================================================================

async function setupTvView() {
    const spotId = routing.getSpotIdFromUrl();
    currentSpotId = spotId;

    if (!spotId) {
        displayError('Invalid spot ID');
        return;
    }

    try {
        const spot = await api.fetchSpot(spotId);
        displaySpot(spot);
        startAutoRefresh(spotId);
    } catch (error) {
        displayError('Failed to load spot data. Please try again.');
        console.error('Error loading spot:', error);
    }
}

// ============================================================================
// START APPLICATION
// ============================================================================

document.addEventListener('DOMContentLoaded', function () {
    initTheme();
    initLanguage();
    setupTvView();
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    stopAutoRefresh();
});
