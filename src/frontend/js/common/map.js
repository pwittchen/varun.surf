// ============================================================================
// MAP UTILITIES
// Common map-related functions for OSM and satellite tile layers
// ============================================================================

import * as date from './date.js';
import * as translations from './translations.js';
import * as weather from './weather.js';

// ============================================================================
// TILE LAYER CONFIGURATIONS
// ============================================================================

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const TILE_CONFIGS = {
    satellite: {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        options: {
            attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
            maxZoom: 19
        }
    },
    osm: {
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        options: {
            attribution: OSM_ATTRIBUTION,
            maxZoom: 19
        }
    }
};

/**
 * Get tile layer configuration for a given layer type
 * @param {string} layerType - 'satellite' or 'osm'
 * @returns {object} Configuration object with url and options
 */
export function getMapTileConfig(layerType) {
    return TILE_CONFIGS[layerType] || TILE_CONFIGS.osm;
}

// ============================================================================
// TILE LAYER MANAGEMENT
// ============================================================================

/**
 * Create a tile layer for a Leaflet map
 * @param {string} layerType - 'satellite' or 'osm'
 * @returns {L.TileLayer} Leaflet tile layer
 */
export function createTileLayer(layerType) {
    const config = getMapTileConfig(layerType);
    return L.tileLayer(config.url, config.options);
}

/**
 * Update the tile layer on a map
 * @param {L.Map} map - Leaflet map instance
 * @param {L.TileLayer|null} currentTileLayer - Current tile layer (will be removed)
 * @param {string} layerType - 'satellite' or 'osm'
 * @returns {L.TileLayer} The new tile layer that was added
 */
export function updateTileLayer(map, currentTileLayer, layerType) {
    if (!map) {
        return null;
    }

    if (currentTileLayer) {
        map.removeLayer(currentTileLayer);
    }

    const newTileLayer = createTileLayer(layerType);
    newTileLayer.addTo(map);
    return newTileLayer;
}

// ============================================================================
// VIEW UTILITIES
// ============================================================================

// Web Mercator stops at ±85.05°, so nothing is painted beyond that latitude.
const WORLD_EDGE_LAT = 85.05;

/**
 * Zoom in until the viewport no longer reaches past the poles.
 *
 * A world view fitted to the spot bounds can end up taller than the projected
 * world, which leaves an empty stripe above the northernmost tile row. Leaflet
 * only keeps fractional zoom while `zoomSnap` is below 1, so the snap is
 * relaxed for the correction and restored right after: the initial view gets
 * just enough extra zoom to close the gap, while every later zoom step still
 * lands on a crisp integer level.
 *
 * @param {L.Map} map - Leaflet map instance
 * @param {number} [step=0.25] - Zoom increment per iteration
 */
export function zoomToFillWorld(map, step = 0.25) {
    if (!map) {
        return;
    }

    const fitsWorld = () => {
        const bounds = map.getBounds();
        return bounds.getNorth() <= WORLD_EDGE_LAT && bounds.getSouth() >= -WORLD_EDGE_LAT;
    };

    if (fitsWorld()) {
        return;
    }

    const previousSnap = map.options.zoomSnap;
    map.options.zoomSnap = step;

    // A full zoom level doubles the world height, which always closes the gap;
    // the iteration cap is only a safety net.
    const maxSteps = Math.ceil(1 / step);
    for (let i = 0; i < maxSteps && !fitsWorld(); i++) {
        map.setZoom(map.getZoom() + step, { animate: false });
    }

    map.options.zoomSnap = previousSnap;
}

// ============================================================================
// LAYER SWITCHER CONTROL
// ============================================================================

// SVG icon for the layer switcher button
const LAYER_SWITCHER_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="m12,18.838c-.572,0-1.143-.153-1.653-.459L.485,12.462c-.474-.284-.627-.898-.343-1.372.283-.475.897-.627,1.372-.343l9.861,5.917c.385.23.864.23,1.249,0l9.861-5.917c.474-.284,1.088-.131,1.372.343s.131,1.088-.343,1.372l-9.861,5.917c-.51.306-1.082.459-1.653.459Zm1.653,3.836l9.861-5.917c.474-.284.627-.898.343-1.372s-.898-.627-1.372-.343l-9.862,5.917c-.384.23-.863.23-1.248,0L1.515,15.042c-.475-.285-1.089-.131-1.372.343-.284.474-.131,1.088.343,1.372l9.861,5.917c.51.307,1.082.459,1.654.459s1.144-.152,1.653-.459Zm-1.653-16.84l5.308-3.185L13.653.456c-1.02-.612-2.287-.612-3.307,0l-3.655,2.193,5.308,3.185Zm11.515.539l-4.263-2.558-5.308,3.185,5.692,3.415,3.879-2.327c.301-.181.485-.506.485-.857s-.184-.677-.485-.857Zm-13.459.627l-5.308-3.185L.485,6.373c-.301.181-.485.506-.485.857s.184.677.485.857l3.879,2.327,5.692-3.415Zm1.944,1.166l-5.692,3.415,4.039,2.423c.51.306,1.081.459,1.653.459s1.143-.153,1.653-.459l4.039-2.423-5.692-3.415Z"/></svg>';

/**
 * Create a Leaflet layer switcher control
 * @param {object} options - Configuration options
 * @param {function} options.getCurrentLayer - Function that returns current layer type ('satellite' or 'osm')
 * @param {function} options.onLayerChange - Callback when layer is changed, receives new layer type
 * @param {string} [options.position='bottomleft'] - Control position
 * @returns {L.Control} Leaflet control instance
 */
export function createLayerSwitcher(options) {
    const {
        getCurrentLayer,
        onLayerChange,
        position = 'bottomleft'
    } = options;

    const LayerSwitcher = L.Control.extend({
        options: {
            position: position
        },

        onAdd: function(map) {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-layer-switcher');

            // Create button with layer icon
            const button = L.DomUtil.create('button', 'layer-switcher-button', container);
            button.type = 'button';
            button.title = 'Switch map layer';
            button.innerHTML = LAYER_SWITCHER_ICON;

            // Create dropdown menu
            const dropdown = L.DomUtil.create('div', 'layer-switcher-dropdown', container);
            dropdown.style.display = 'none';

            // Create dropdown options with translation keys
            const layerOptions = [
                { value: 'satellite', translationKey: 'mapLayerSatellite' },
                { value: 'osm', translationKey: 'mapLayerOsm' }
            ];

            layerOptions.forEach(option => {
                const optionEl = L.DomUtil.create('div', 'layer-switcher-option', dropdown);
                optionEl.textContent = translations.t(option.translationKey);
                optionEl.dataset.value = option.value;
                optionEl.dataset.translationKey = option.translationKey;

                if (option.value === getCurrentLayer()) {
                    optionEl.classList.add('active');
                }

                L.DomEvent.on(optionEl, 'click', function(e) {
                    L.DomEvent.stopPropagation(e);

                    // Update active state
                    dropdown.querySelectorAll('.layer-switcher-option').forEach(opt => {
                        opt.classList.remove('active');
                    });
                    optionEl.classList.add('active');

                    // Notify about layer change
                    onLayerChange(option.value);

                    // Close dropdown
                    dropdown.style.display = 'none';
                    button.classList.remove('open');
                });
            });

            // Toggle dropdown on the button click
            L.DomEvent.on(button, 'click', function(e) {
                L.DomEvent.stopPropagation(e);
                const isOpen = dropdown.style.display === 'block';
                dropdown.style.display = isOpen ? 'none' : 'block';
                button.classList.toggle('open', !isOpen);
            });

            // Close dropdown when clicking outside
            L.DomEvent.on(map.getContainer(), 'click', function() {
                dropdown.style.display = 'none';
                button.classList.remove('open');
            });

            L.DomEvent.disableClickPropagation(container);

            return container;
        }
    });

    return new LayerSwitcher();
}

// ============================================================================
// RESET VIEW CONTROL
// ============================================================================

// SVG crosshair icon for the reset view button
const RESET_VIEW_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><circle cx="12" cy="12" r="3"/></svg>';

/**
 * Lift the bottom-left controls onto the same line as the bottom-right ones.
 * The attribution sits in the bottom-right corner underneath the reset view
 * control, so the crosshair floats an attribution's height higher than the
 * layer switcher opposite it. The attribution wraps to two lines in a narrow
 * map, so the height it takes cannot be a constant in the stylesheet - it is
 * measured here and followed with a ResizeObserver.
 * @param {L.Map} map - The map whose corners should line up
 * @returns {ResizeObserver|null} Observer to disconnect when the control goes
 */
function alignBottomLeftWithAttribution(map) {
    const mapContainer = map.getContainer();
    const corner = mapContainer.querySelector('.leaflet-bottom.leaflet-left');
    const attribution = mapContainer.querySelector('.leaflet-control-attribution');

    if (!corner || !attribution) {
        return null;
    }

    // The corner is absolutely positioned at bottom: 0, so a bottom margin
    // pushes it up - past the attribution and onto the crosshair's line.
    const sync = () => {
        corner.style.marginBottom = `${attribution.offsetHeight}px`;
    };
    sync();

    if (typeof ResizeObserver !== 'function') {
        return null;
    }

    const observer = new ResizeObserver(sync);
    observer.observe(attribution);
    return observer;
}

/**
 * Create a Leaflet control that recenters the map on the spot location
 * @param {object} options - Configuration options
 * @param {number} options.lat - Spot latitude
 * @param {number} options.lon - Spot longitude
 * @param {number} [options.zoom=13] - Zoom level to reset to
 * @param {string} [options.position='bottomright'] - Control position
 * @param {function} [options.onReset] - Called with the map after recentering
 * @returns {L.Control} Leaflet control instance
 */
export function createResetViewControl(options) {
    const {
        lat,
        lon,
        zoom = 13,
        position = 'bottomright',
        onReset = null
    } = options;

    const ResetViewControl = L.Control.extend({
        options: {
            position: position
        },

        onAdd: function(map) {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-reset-view');

            const button = L.DomUtil.create('button', 'reset-view-button', container);
            button.type = 'button';
            button.title = translations.t('mapResetView');
            button.innerHTML = RESET_VIEW_ICON;

            L.DomEvent.on(button, 'click', function(e) {
                L.DomEvent.stopPropagation(e);
                map.setView([lat, lon], zoom);
                if (typeof onReset === 'function') {
                    onReset(map);
                }
            });

            L.DomEvent.disableClickPropagation(container);

            // The crosshair rides above the attribution; the layer switcher in
            // the opposite corner has to be lifted by the same amount to stay
            // on its line.
            this._attributionObserver = alignBottomLeftWithAttribution(map);

            return container;
        },

        onRemove: function() {
            if (this._attributionObserver) {
                this._attributionObserver.disconnect();
                this._attributionObserver = null;
            }
        }
    });

    return new ResetViewControl();
}

/**
 * Update layer switcher labels when language changes
 * Finds all layer switcher dropdowns and updates their option labels
 */
export function updateLayerSwitcherLabels() {
    const dropdowns = document.querySelectorAll('.layer-switcher-dropdown');
    dropdowns.forEach(dropdown => {
        const options = dropdown.querySelectorAll('.layer-switcher-option');
        options.forEach(optionEl => {
            const translationKey = optionEl.dataset.translationKey;
            if (translationKey) {
                optionEl.textContent = translations.t(translationKey);
            }
        });
    });
}

// ============================================================================
// MARKER UTILITIES
// ============================================================================

/**
 * Create a custom marker icon for Leaflet
 * @param {string} [colorClass=''] - CSS class for marker color (e.g., 'custom-marker-red', 'wind-light', 'wind-medium')
 * @returns {L.DivIcon} Leaflet div icon
 */
export function createMarkerIcon(colorClass = '') {
    return L.divIcon({
        className: 'custom-marker-icon',
        html: `<div class="custom-marker ${colorClass}"><div class="marker-dot"></div></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
    });
}

// ============================================================================
// WIND OVERLAY (interpolated field)
// Renders wind visualization from the app's own per-spot data (no external
// map embeds). Modes: 'off' | 'field'.
//
// The 'field' mode draws one overlay in two passes: a colour wash for how hard
// it blows, and animated particles on top for where it blows. Both interpolate
// from the same samples over the same influence radius, so they always describe
// the same patch of water.
// ============================================================================

export const WIND_OVERLAY_MODES = ['off', 'field'];

// Colour for no wind at all (< 5 kts): flat grey. Nothing is happening, so it
// must not compete with the colours that mean something.
const WIND_FIELD_GRAY = [100, 116, 139];

// Gradient stops in knots, cold -> warm. Grey (no wind) fades into blue for wind
// that blows but is not rideable (5-11 kts), then green from exactly 12 kts up
// (aligned with the app's wind classes), through amber to red.
const WIND_FIELD_STOPS = [
    { kt: 5, rgb: [100, 116, 139] },  // calm (grey) - start of the blue ramp
    { kt: 8, rgb: [59, 130, 246] },   // light (blue)
    { kt: 11, rgb: [34, 211, 238] },  // light (cyan), just below rideable
    { kt: 12, rgb: [46, 230, 109] },  // moderate (green)
    { kt: 18, rgb: [245, 158, 11] },  // strong (amber)
    { kt: 25, rgb: [245, 72, 74] },   // extreme (red)
    { kt: 35, rgb: [176, 20, 42] }    // very extreme (deep red)
];

// How far a single spot influences the field, in screen pixels at the reference
// zoom, and the fraction of that radius held at full strength before it fades
// out. Shared by the colour wash and the particles so the two passes cover the
// same ground.
export const WIND_FIELD_MAX_DIST = 70;
export const WIND_FIELD_FADE_FROM = 0.5;

// Above the reference zoom the radius doubles per zoom level, so the field keeps
// covering the same patch of ground instead of shrinking into a small blob
// around each spot when the map is zoomed in on a single spot. Capped so a deep
// zoom doesn't grow the per-pixel interpolation work without bound. Below the
// reference zoom the pixel radius is held, which is what keeps the country- and
// continent-wide views looking the way they do.
const WIND_FIELD_REFERENCE_ZOOM = 8;
const WIND_FIELD_MAX_GROWTH = 8;

/**
 * Influence radius of a single spot at the given zoom, in screen pixels.
 * @param {number} zoom - Map zoom level
 * @returns {number} Radius in pixels
 */
export function windFieldRadius(zoom) {
    if (!Number.isFinite(zoom) || zoom <= WIND_FIELD_REFERENCE_ZOOM) {
        return WIND_FIELD_MAX_DIST;
    }
    const growth = Math.min(WIND_FIELD_MAX_GROWTH, Math.pow(2, zoom - WIND_FIELD_REFERENCE_ZOOM));
    return WIND_FIELD_MAX_DIST * growth;
}

/**
 * Map a wind speed (knots) to an [r,g,b] colour. Below 5 kts the field is grey
 * (no wind), 5-11 kts ramps through blue (blowing but not rideable), and from
 * 12 kts up it interpolates green -> amber -> red.
 * @param {number} kt - Wind speed in knots
 * @returns {number[]} [r, g, b]
 */
export function windFieldColor(kt) {
    const stops = WIND_FIELD_STOPS;
    if (kt < stops[0].kt) return WIND_FIELD_GRAY;
    if (kt >= stops[stops.length - 1].kt) return stops[stops.length - 1].rgb;
    for (let i = 1; i < stops.length; i++) {
        if (kt <= stops[i].kt) {
            const a = stops[i - 1];
            const b = stops[i];
            const f = (kt - a.kt) / (b.kt - a.kt);
            return [
                Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f),
                Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f),
                Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f)
            ];
        }
    }
    return stops[stops.length - 1].rgb;
}

/**
 * Extract a plottable wind sample from a spot.
 * @param {object} spot - Spot object (needs coordinates)
 * @param {function} getConditions - Returns { wind, gusts, direction, isCurrent } or null
 * @returns {{lat:number, lon:number, wind:number, direction:string, isCurrent:boolean}|null}
 */
export function getWindSample(spot, getConditions) {
    if (!spot || !spot.coordinates) {
        return null;
    }
    const { lat, lon } = spot.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return null;
    }
    const conditions = getConditions ? getConditions(spot) : null;
    if (!conditions || !Number.isFinite(conditions.wind)) {
        return null;
    }
    return {
        lat,
        lon,
        wind: conditions.wind,
        direction: conditions.direction || '',
        isCurrent: !!conditions.isCurrent
    };
}

// ============================================================================
// CLUSTERING
// Spots that sit on top of each other in a zoomed-out view are merged into a
// single marker. Grouping happens in screen pixels, so it dissolves by itself
// as the user zooms in and never depends on the geographic scale.
// ============================================================================

// Spots closer than this many screen pixels are merged into one cluster.
export const CLUSTER_RADIUS_PX = 60;

// From this zoom level up every spot is drawn on its own, however close it is.
export const CLUSTER_MAX_ZOOM = 10;

// Cardinal directions with a meaningful bearing. An unknown/empty direction is
// skipped when averaging instead of being treated as north.
export const CARDINAL_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * Group nearby points into clusters based on their distance on screen.
 *
 * Greedy single-pass grouping: each ungrouped point seeds a cluster and takes
 * every remaining point within the pixel radius. With ~100 spots the quadratic
 * scan is far cheaper than maintaining an index, and the result is stable for a
 * given zoom level.
 *
 * @param {L.Map} map - Leaflet map instance (provides the projection and zoom)
 * @param {Array} points - Items to cluster; each needs { lat, lon }
 * @param {object} [options] - { radius, maxZoom }
 * @returns {Array<{lat:number, lon:number, points:Array}>} Clusters (single-point ones included)
 */
export function clusterPoints(map, points, options = {}) {
    const {
        radius = CLUSTER_RADIUS_PX,
        maxZoom = CLUSTER_MAX_ZOOM
    } = options;

    const valid = Array.isArray(points)
        ? points.filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        : [];

    const asSingletons = () => valid.map(p => ({ lat: p.lat, lon: p.lon, points: [p] }));

    if (!map || valid.length === 0) {
        return asSingletons();
    }

    const zoom = map.getZoom();
    if (!Number.isFinite(zoom) || zoom > maxZoom) {
        return asSingletons();
    }

    const projected = valid.map(p => ({ point: p, xy: map.project([p.lat, p.lon], zoom) }));
    const grouped = new Array(projected.length).fill(false);
    const radiusSq = radius * radius;
    const clusters = [];

    for (let i = 0; i < projected.length; i++) {
        if (grouped[i]) {
            continue;
        }
        grouped[i] = true;

        const members = [projected[i]];
        for (let j = i + 1; j < projected.length; j++) {
            if (grouped[j]) {
                continue;
            }
            const dx = projected[j].xy.x - projected[i].xy.x;
            const dy = projected[j].xy.y - projected[i].xy.y;
            if (dx * dx + dy * dy <= radiusSq) {
                grouped[j] = true;
                members.push(projected[j]);
            }
        }

        if (members.length === 1) {
            // Keep the exact position so a lone spot never drifts off its coast.
            clusters.push({ lat: valid[i].lat, lon: valid[i].lon, points: [valid[i]] });
            continue;
        }

        // Centroid in projected space, converted back to lat/lon.
        let sumX = 0;
        let sumY = 0;
        members.forEach(m => {
            sumX += m.xy.x;
            sumY += m.xy.y;
        });
        const center = map.unproject(L.point(sumX / members.length, sumY / members.length), zoom);

        clusters.push({
            lat: center.lat,
            lon: center.lng,
            points: members.map(m => m.point)
        });
    }

    return clusters;
}

/**
 * Average wind speed of a set of samples.
 * @param {Array<{wind:number}>} samples - Wind samples
 * @returns {number|null} Mean wind speed in knots, or null when there is none
 */
export function averageWindSpeed(samples) {
    const winds = samples.map(s => s.wind).filter(Number.isFinite);
    if (winds.length === 0) {
        return null;
    }
    return winds.reduce((sum, w) => sum + w, 0) / winds.length;
}

/**
 * Bubble diameter for a cluster: grows with the number of spots but stays
 * bounded so a dense area never swallows the map.
 * @param {number} count - Number of spots in the cluster
 * @returns {number} Diameter in pixels
 */
export function clusterBubbleSize(count) {
    if (count < 5) return 32;
    if (count < 10) return 38;
    if (count < 25) return 44;
    return 50;
}

/**
 * Tooltip text for a cluster marker.
 * @param {number} count - Number of spots in the cluster
 * @returns {string} Localized "N spots" label
 */
function clusterTitle(count) {
    return `${count} ${translations.t('mapClusterSpotsLabel')}`;
}

/**
 * Zoom the map in on the spots behind a cluster marker.
 * @param {L.Map} map - Leaflet map instance
 * @param {Array<{lat:number, lon:number}>} points - Clustered points
 */
function zoomToCluster(map, points) {
    if (!map || points.length === 0) {
        return;
    }

    const bounds = L.latLngBounds(points.map(p => [p.lat, p.lon]));
    if (bounds.getNorth() === bounds.getSouth() && bounds.getEast() === bounds.getWest()) {
        // Spots share the exact same coordinates - bounds have no extent to fit.
        map.setView([points[0].lat, points[0].lon], Math.min(map.getZoom() + 2, map.getMaxZoom() || 19));
        return;
    }

    map.fitBounds(bounds, { padding: [40, 40], maxZoom: CLUSTER_MAX_ZOOM + 2 });
}

/**
 * Create a Leaflet layer group of spot markers (dots), clustered when the map
 * is zoomed out. A cluster renders as a bubble carrying the number of spots,
 * coloured by their average wind; clicking it zooms in on its members.
 * @param {L.Map} map - Leaflet map instance
 * @param {Array} spots - Spot objects
 * @param {function} getConditions - Returns wind conditions for a spot
 * @param {function} [buildPopup] - Optional (spot) => popup HTML string
 * @returns {L.LayerGroup} Leaflet layer group
 */
export function createSpotMarkerLayer(map, spots, getConditions, buildPopup) {
    const group = L.layerGroup();
    if (!Array.isArray(spots)) {
        return group;
    }

    const points = [];
    spots.forEach(spot => {
        if (!spot || !spot.coordinates) {
            return;
        }
        const { lat, lon } = spot.coordinates;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            return;
        }
        const conditions = getConditions ? getConditions(spot) : null;
        points.push({
            lat,
            lon,
            spot,
            wind: conditions && Number.isFinite(conditions.wind) ? conditions.wind : null
        });
    });

    clusterPoints(map, points).forEach(cluster => {
        if (cluster.points.length === 1) {
            const point = cluster.points[0];
            const windClass = point.wind === null ? 'wind-no-data' : weather.getMapWindClass(point.wind);

            const marker = L.marker([cluster.lat, cluster.lon], {
                icon: createMarkerIcon(windClass)
            });

            if (typeof buildPopup === 'function') {
                // The spot behind the marker, so a caller that rebuilds the layer
                // can find its way back to the popup that was open before.
                marker.spot = point.spot;
                marker.bindPopup(buildPopup(point.spot));
            }

            marker.addTo(group);
            return;
        }

        const count = cluster.points.length;
        const avgWind = averageWindSpeed(cluster.points.filter(p => p.wind !== null));
        const windClass = avgWind === null ? 'wind-no-data' : weather.getMapWindClass(avgWind);
        const size = clusterBubbleSize(count);

        const icon = L.divIcon({
            className: 'map-cluster-icon',
            html: `<div class="map-cluster-bubble ${windClass}" style="width:${size}px;height:${size}px">${count}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2]
        });

        const marker = L.marker([cluster.lat, cluster.lon], {
            icon,
            title: clusterTitle(count),
            keyboard: false
        });
        marker.on('click', () => zoomToCluster(map, cluster.points));
        marker.addTo(group);
    });

    return group;
}

/**
 * Windguru id of the spot whose marker popup is open in a marker layer.
 *
 * A marker layer is thrown away and rebuilt whenever the conditions behind it
 * change, which closes whatever popup was open. Asking first is what lets the
 * caller put it back afterwards.
 *
 * @param {L.LayerGroup} group - Group from createSpotMarkerLayer
 * @returns {number|null} The spot's wgId, or null when no popup is open
 */
export function findOpenSpotPopup(group) {
    let wgId = null;

    group.eachLayer(layer => {
        if (wgId === null && layer.spot && typeof layer.isPopupOpen === 'function' && layer.isPopupOpen()) {
            wgId = layer.spot.wgId;
        }
    });

    return wgId;
}

/**
 * Reopen the popup of the marker standing for a spot. A spot swallowed by a
 * cluster has no marker of its own to reopen, so nothing happens.
 * @param {L.LayerGroup} group - Group from createSpotMarkerLayer
 * @param {number} wgId - Windguru id of the spot
 * @returns {boolean} True when the popup was reopened
 */
export function openSpotPopup(group, wgId) {
    let opened = false;

    group.eachLayer(layer => {
        if (!opened && layer.spot && layer.spot.wgId === wgId && typeof layer.openPopup === 'function') {
            layer.openPopup();
            opened = true;
        }
    });

    return opened;
}

// ============================================================================
// SPOT SIDE PEEK
// A panel over the right edge of the map carrying the long read a marker popup
// has no room for: what the spot is like, what it is doing right now and what
// the forecast says. The popup keeps everything it had - the peek is offered
// next to it, not instead of it - and the map underneath stays exactly where the
// visitor left it, which is what separates a peek from opening the spot page.
//
// Desktop only: on a phone a 360px panel is the whole screen, so the spot page
// itself is the better answer there. Callers are expected to keep the trigger
// off the popup on narrow viewports; the stylesheet keeps the panel off too.
// ============================================================================

// Panel width in pixels. Mirrors --map-side-peek-width in the stylesheet: the
// value is needed here to keep a marker from hiding underneath the panel.
export const SIDE_PEEK_WIDTH_PX = 360;

// Free space kept between a marker and the panel edge when the map is nudged
// aside, so the marker doesn't end up glued to it.
const SIDE_PEEK_MARKER_GAP_PX = 32;

// How long the panel's scrollbar stays visible after the last scroll
const SIDE_PEEK_SCROLLBAR_HIDE_MS = 800;

const SIDE_PEEK_CLOSE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>';

/**
 * Create the side peek panel for a map or the globe.
 *
 * The panel is mounted inside the map's own container, so it covers the map and
 * nothing else - a slider under the map keeps working while the peek is open.
 * Its content is written by the caller; everything here is chrome: the close
 * button, the Escape key, and keeping the map from reacting to clicks, drags and
 * wheel events that land on the panel.
 *
 * A Leaflet map is passed as `map`. Anything else that wants the panel - the
 * globe - passes the element to mount it in as `container`, and says how to move
 * a point out from under it with `reveal(lat, lon, insetPx)`.
 *
 * @param {object} options - Configuration options
 * @param {L.Map} [options.map] - Leaflet map instance the panel belongs to
 * @param {HTMLElement} [options.container] - Element to mount in, without a map
 * @param {function} [options.reveal] - Moves a point clear of the panel, without a map
 * @param {function} [options.onClose] - Called after the panel is closed
 * @returns {{element:HTMLElement, isOpen:function, open:function, setContent:function,
 *   revealPoint:function, close:function, refreshLabels:function, destroy:function}|null}
 *   Null without a map or a container
 */
export function createSpotSidePeek(options = {}) {
    const { map = null, reveal = null, onClose = null } = options;

    const mapContainer = map ? map.getContainer() : options.container;
    if (!mapContainer) {
        return null;
    }

    const create = (tagName, className, parent) => {
        const el = document.createElement(tagName);
        el.className = className;
        parent.appendChild(el);
        return el;
    };

    const element = create('aside', 'map-side-peek', mapContainer);
    element.setAttribute('role', 'complementary');
    element.setAttribute('aria-hidden', 'true');

    // Header and footer sit outside the scrolling body: which spot is being read
    // and the way onto its page are the panel's own chrome, so they stay on
    // screen however far down the forecast has been scrolled.
    const header = create('div', 'map-side-peek-header', element);
    const headerContent = create('div', 'map-side-peek-header-content', header);

    const closeButton = create('button', 'map-side-peek-close', header);
    closeButton.type = 'button';
    closeButton.innerHTML = SIDE_PEEK_CLOSE_ICON;

    const body = create('div', 'map-side-peek-body', element);
    const footer = create('div', 'map-side-peek-footer', element);

    // Scrolling the forecast table must not zoom the map underneath it, and a
    // drag that starts on the panel must not pan the map away behind it. The
    // globe listens on its own canvas, a sibling of the panel, so nothing that
    // lands on the panel reaches it in the first place.
    if (map) {
        L.DomEvent.disableClickPropagation(element);
        L.DomEvent.disableScrollPropagation(element);
    }

    // The scrollbar is painted only while the visitor scrolls. A position set by
    // the code below fires the same event, so it is recorded and told apart.
    let scrollbarTimer = null;
    let settledScrollTop = 0;

    const scrollBodyTo = (scrollTop) => {
        body.scrollTop = scrollTop;
        settledScrollTop = body.scrollTop;
    };

    body.addEventListener('scroll', () => {
        if (body.scrollTop === settledScrollTop) {
            return;
        }
        settledScrollTop = body.scrollTop;
        body.classList.add('scrolling');
        clearTimeout(scrollbarTimer);
        scrollbarTimer = setTimeout(() => body.classList.remove('scrolling'), SIDE_PEEK_SCROLLBAR_HIDE_MS);
    }, { passive: true });

    let opened = false;

    const refreshLabels = () => {
        const label = translations.t('mapSidePeekClose');
        closeButton.title = label;
        closeButton.setAttribute('aria-label', label);
    };
    refreshLabels();

    /**
     * Write the panel's three slots.
     *
     * The scroll position survives: the content is refreshed under a reader who
     * did not ask for anything, and losing their place in the forecast table
     * every time the data comes round would be its own bug.
     *
     * @param {object} content - { header, body, footer } markup, all optional
     */
    const setContent = (content = {}) => {
        const scrollTop = body.scrollTop;
        headerContent.innerHTML = content.header || '';
        body.innerHTML = content.body || '';
        scrollBodyTo(scrollTop);
        footer.innerHTML = content.footer || '';
        footer.hidden = !content.footer;
    };

    // The content is left where it is: emptying it here would blank the panel
    // halfway through the slide out.
    const close = () => {
        if (!opened) {
            return;
        }
        opened = false;
        element.classList.remove('open');
        element.setAttribute('aria-hidden', 'true');
        mapContainer.classList.remove('map-with-side-peek');
        if (typeof onClose === 'function') {
            onClose();
        }
    };

    /**
     * Nudge the map sideways when the spot behind the panel would be covered by
     * it. Only ever pans left, and only by the overlap, so the view the visitor
     * built stays as close to where it was as the panel allows.
     * @param {number} lat - Spot latitude
     * @param {number} lon - Spot longitude
     */
    const revealPoint = (lat, lon) => {
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            return;
        }
        if (!map) {
            if (typeof reveal === 'function') {
                reveal(lat, lon, SIDE_PEEK_WIDTH_PX + SIDE_PEEK_MARKER_GAP_PX);
            }
            return;
        }
        const point = map.latLngToContainerPoint([lat, lon]);
        const limit = map.getSize().x - SIDE_PEEK_WIDTH_PX - SIDE_PEEK_MARKER_GAP_PX;
        const overlap = point.x - limit;
        if (overlap > 0) {
            map.panBy([overlap, 0]);
        }
    };

    // A different spot starts at the top - unlike a refresh, this is content the
    // visitor did ask for.
    const open = (content = {}) => {
        setContent(content);
        scrollBodyTo(0);
        opened = true;
        element.classList.add('open');
        element.setAttribute('aria-hidden', 'false');
        mapContainer.classList.add('map-with-side-peek');
    };

    const onKeyDown = (event) => {
        if (event.key === 'Escape' && opened) {
            close();
        }
    };

    document.addEventListener('keydown', onKeyDown);
    closeButton.addEventListener('click', close);

    return {
        element,
        isOpen: () => opened,
        open,
        setContent,
        revealPoint,
        close,
        refreshLabels,
        destroy: () => {
            document.removeEventListener('keydown', onKeyDown);
            clearTimeout(scrollbarTimer);
            mapContainer.classList.remove('map-with-side-peek');
            element.remove();
        }
    };
}

/**
 * Create an interpolated wind-field layer for the given spots.
 *
 * Unlike a density heatmap (which sums overlapping points and therefore lights
 * up wherever spots are clustered), this uses inverse-distance weighting to
 * compute the *average* wind magnitude at each screen pixel. Colour reflects
 * how hard it blows; clustering of spots does not inflate it. Opacity fades
 * toward the edge of each spot's influence radius so isolated spots don't draw
 * hard circles, and does NOT grow with density.
 *
 * Rendered as an L.GridLayer of canvas tiles (handles pan/zoom for free, no
 * external plugin required).
 *
 * @param {Array} spots - Spot objects
 * @param {function} getConditions - Returns wind conditions for a spot
 * @returns {L.GridLayer} Leaflet grid layer
 */
export function createWindHeatLayer(spots, getConditions) {
    const samples = [];
    if (Array.isArray(spots)) {
        spots.forEach(spot => {
            const sample = getWindSample(spot, getConditions);
            if (sample) {
                samples.push(sample);
            }
        });
    }

    const STEP = 8;              // sampling block size in px (divides 256 -> seamless across tiles)
    const BASE_ALPHA = 0.6;

    const WindFieldLayer = L.GridLayer.extend({
        createTile: function(coords) {
            const tile = document.createElement('canvas');
            const size = this.getTileSize();
            tile.width = size.x;
            tile.height = size.y;

            const map = this._map;
            if (!map || samples.length === 0) {
                return tile;
            }

            const zoom = coords.z;
            const originX = coords.x * size.x;
            const originY = coords.y * size.y;

            const MAX_DIST = windFieldRadius(zoom);
            const MAX_DIST_SQ = MAX_DIST * MAX_DIST;
            const FADE_FROM = MAX_DIST * WIND_FIELD_FADE_FROM;

            // Project samples into layer-pixel space at this zoom; keep only those
            // that can influence this tile (within MAX_DIST of the tile bounds).
            const pts = [];
            for (const s of samples) {
                const p = map.project([s.lat, s.lon], zoom);
                if (p.x < originX - MAX_DIST || p.x > originX + size.x + MAX_DIST ||
                    p.y < originY - MAX_DIST || p.y > originY + size.y + MAX_DIST) {
                    continue;
                }
                pts.push({ x: p.x, y: p.y, wind: s.wind });
            }
            if (pts.length === 0) {
                return tile;
            }

            const ctx = tile.getContext('2d');

            for (let y = 0; y < size.y; y += STEP) {
                for (let x = 0; x < size.x; x += STEP) {
                    const px = originX + x + STEP / 2;
                    const py = originY + y + STEP / 2;

                    let wsum = 0;
                    let vsum = 0;
                    let nearestSq = Infinity;

                    for (let i = 0; i < pts.length; i++) {
                        const dx = pts[i].x - px;
                        const dy = pts[i].y - py;
                        const dSq = dx * dx + dy * dy;
                        if (dSq < nearestSq) {
                            nearestSq = dSq;
                        }
                        if (dSq > MAX_DIST_SQ) {
                            continue;
                        }
                        const w = 1 / (dSq + 1); // inverse-distance, power 2
                        wsum += w;
                        vsum += w * pts[i].wind;
                    }

                    if (wsum === 0) {
                        continue;
                    }

                    const wind = vsum / wsum; // averaged magnitude (density-independent)
                    const nearest = Math.sqrt(nearestSq);
                    const edge = Math.max(0, Math.min(1, (MAX_DIST - nearest) / (MAX_DIST - FADE_FROM)));
                    const alpha = BASE_ALPHA * edge;
                    if (alpha <= 0.01) {
                        continue;
                    }

                    const rgb = windFieldColor(wind);
                    ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
                    ctx.fillRect(x, y, STEP, STEP);
                }
            }

            return tile;
        }
    });

    return new WindFieldLayer({
        // Render above the base tiles (default GridLayer pane is 'tilePane', which
        // gets covered when the satellite/OSM base layer is swapped).
        pane: 'overlayPane',
        className: 'wind-field-layer',
        updateWhenZooming: false,
        keepBuffer: 2
    });
}

// ============================================================================
// WIND PARTICLES
// The moving half of the field overlay: animated streaklines drifting along the
// same inverse-distance interpolation the colour wash paints, the way
// Windfinder/Windy animate their maps. Direction is interpolated too (as a
// vector), so particles bend between neighbouring spots instead of jumping.
// ============================================================================

// Vector-field resolution in screen pixels. Small enough that trajectories look
// smooth after bilinear sampling, coarse enough to rebuild in a few ms.
const PARTICLE_GRID_STEP = 16;

// Particles die where the field is this weak - i.e. far from every spot.
export const PARTICLE_MIN_FIELD = 0.05;

// Screen pixels travelled per knot per frame (at 60 fps).
export const PARTICLE_SPEED = 0.09;

// Frames a particle lives before it respawns somewhere else. Randomised per
// particle so the whole field never blinks at once.
export const PARTICLE_LIFE = 60;

// Per-frame alpha erased from the canvas; controls how long the trails linger.
export const PARTICLE_TRAIL_FADE = 0.12;

// Particle budget: scaled by the number of spots in view so a single visible
// spot doesn't get a dense blob crammed into its influence radius.
export const PARTICLES_PER_SPOT = 18;
export const PARTICLES_MIN = 40;
export const PARTICLES_MAX = 1400;

// The canvas is grown beyond the viewport so a short pan (during which the
// animation is frozen) doesn't reveal an empty edge.
const PARTICLE_CANVAS_MARGIN = 96;

// Frames advected for the single static frame drawn under reduced motion.
export const PARTICLE_STATIC_STEPS = 26;

// How far the streak colour is pushed toward white. The wash underneath already
// carries the speed as hue, so the particles only have to stay legible on top of
// it - lightness, not hue, is what separates the two passes.
const PARTICLE_LIGHTEN = 0.65;

// Streak width, and the darker halo stroked underneath it so the light streaks
// survive a pale base map as well as the satellite one.
export const PARTICLE_WIDTH = 1.4;
export const PARTICLE_HALO_WIDTH = 3;
export const PARTICLE_HALO_ALPHA = 0.35;

/**
 * Particle colour for a wind speed: the field palette lightened toward white.
 * @param {number} kt - Wind speed in knots
 * @returns {number[]} [r, g, b]
 */
export function windParticleColor(kt) {
    const rgb = windFieldColor(kt);
    return [
        Math.round(rgb[0] + (255 - rgb[0]) * PARTICLE_LIGHTEN),
        Math.round(rgb[1] + (255 - rgb[1]) * PARTICLE_LIGHTEN),
        Math.round(rgb[2] + (255 - rgb[2]) * PARTICLE_LIGHTEN)
    ];
}

/**
 * Project wind samples into canvas pixel space and turn each into a velocity
 * vector. Samples without a usable cardinal direction are dropped - guessing
 * north for them would drag the whole neighbourhood the wrong way.
 * @param {L.Map} map - Leaflet map instance
 * @param {Array} samples - Wind samples ({ lat, lon, wind, direction })
 * @param {{x:number, y:number}} size - Canvas size in pixels
 * @param {number} margin - Offset between container and canvas coordinates
 * @param {number} radius - Influence radius in pixels at the current zoom
 * @returns {Array<{x:number, y:number, u:number, v:number}>} Velocity points
 */
function projectWindVectors(map, samples, size, margin, radius) {
    const points = [];

    samples.forEach(sample => {
        if (!CARDINAL_DIRECTIONS.includes(sample.direction)) {
            return;
        }

        const projected = map.latLngToContainerPoint([sample.lat, sample.lon]);
        const x = projected.x + margin;
        const y = projected.y + margin;
        if (x < -radius || x > size.x + radius ||
            y < -radius || y > size.y + radius) {
            return;
        }

        // App convention: the wind direction names where the wind comes FROM,
        // so particles have to travel along the opposite bearing.
        const rad = ((weather.getWindRotation(sample.direction) + 180) % 360) * Math.PI / 180;
        points.push({
            x,
            y,
            u: Math.sin(rad) * sample.wind,
            v: -Math.cos(rad) * sample.wind
        });
    });

    return points;
}

/**
 * Build the interpolated velocity field covering the canvas.
 *
 * Each grid node averages the surrounding velocity vectors with inverse-distance
 * weighting, and carries a strength in [0,1] that fades toward the edge of the
 * sampled area. Vectors are averaged as components, so opposing winds cancel
 * into a calm zone instead of averaging into a meaningless middle bearing.
 *
 * @param {Array} points - Velocity points from projectWindVectors
 * @param {{x:number, y:number}} size - Canvas size in pixels
 * @param {number} radius - Influence radius in pixels at the current zoom
 * @returns {{cols:number, rows:number, u:Float32Array, v:Float32Array, strength:Float32Array}}
 */
function buildWindField(points, size, radius) {
    const cols = Math.ceil(size.x / PARTICLE_GRID_STEP) + 1;
    const rows = Math.ceil(size.y / PARTICLE_GRID_STEP) + 1;
    const u = new Float32Array(cols * rows);
    const v = new Float32Array(cols * rows);
    const strength = new Float32Array(cols * rows);
    const maxDistSq = radius * radius;
    const fadeSpan = radius * (1 - WIND_FIELD_FADE_FROM);

    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const px = col * PARTICLE_GRID_STEP;
            const py = row * PARTICLE_GRID_STEP;

            let weightSum = 0;
            let uSum = 0;
            let vSum = 0;
            let nearestSq = Infinity;

            for (let i = 0; i < points.length; i++) {
                const dx = points[i].x - px;
                const dy = points[i].y - py;
                const distSq = dx * dx + dy * dy;
                if (distSq < nearestSq) {
                    nearestSq = distSq;
                }
                if (distSq > maxDistSq) {
                    continue;
                }
                const weight = 1 / (distSq + 1); // inverse-distance, power 2
                weightSum += weight;
                uSum += weight * points[i].u;
                vSum += weight * points[i].v;
            }

            if (weightSum === 0) {
                continue;
            }

            const index = row * cols + col;
            u[index] = uSum / weightSum;
            v[index] = vSum / weightSum;

            const nearest = Math.sqrt(nearestSq);
            strength[index] = Math.max(0, Math.min(1, (radius - nearest) / fadeSpan));
        }
    }

    return { cols, rows, u, v, strength };
}

/**
 * Bilinearly sample the velocity field at a pixel position.
 * @param {object} field - Field from buildWindField
 * @param {number} x - Canvas x coordinate
 * @param {number} y - Canvas y coordinate
 * @param {number[]} out - Reused [u, v, strength] output array
 * @returns {boolean} False when the position lies outside the field
 */
function sampleWindField(field, x, y, out) {
    const gx = x / PARTICLE_GRID_STEP;
    const gy = y / PARTICLE_GRID_STEP;
    const col = Math.floor(gx);
    const row = Math.floor(gy);

    if (col < 0 || row < 0 || col + 1 >= field.cols || row + 1 >= field.rows) {
        return false;
    }

    const fx = gx - col;
    const fy = gy - row;
    const i00 = row * field.cols + col;
    const i10 = i00 + 1;
    const i01 = i00 + field.cols;
    const i11 = i01 + 1;

    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;

    out[0] = field.u[i00] * w00 + field.u[i10] * w10 + field.u[i01] * w01 + field.u[i11] * w11;
    out[1] = field.v[i00] * w00 + field.v[i10] * w10 + field.v[i01] * w01 + field.v[i11] * w11;
    out[2] = field.strength[i00] * w00 + field.strength[i10] * w10
        + field.strength[i01] * w01 + field.strength[i11] * w11;

    return true;
}

/**
 * Pick a random spawn position inside some spot's influence radius.
 *
 * Spawning uniformly across the canvas would waste most particles on empty
 * water, so a random spot is picked first and the particle is dropped in its
 * disc (square-rooted radius keeps the distribution even across the disc).
 *
 * @param {Array} points - Velocity points from projectWindVectors
 * @param {object} particle - Particle to reposition (mutated)
 * @param {number} radius - Influence radius in pixels at the current zoom
 */
function respawnParticle(points, particle, radius) {
    const origin = points[Math.floor(Math.random() * points.length)];
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * radius;

    particle.x = origin.x + Math.cos(angle) * distance;
    particle.y = origin.y + Math.sin(angle) * distance;
    particle.age = Math.floor(Math.random() * PARTICLE_LIFE);
}

/**
 * Create an animated wind-particle layer for the given spots.
 *
 * Particles are advected through the interpolated wind field on a canvas that
 * covers the viewport, leaving fading trails. Meant to be stacked on top of
 * createWindHeatLayer: both read the same samples over the same radius, and the
 * streaks are drawn in a lightened version of the wash's own palette so they
 * stay legible against it.
 *
 * The animation is frozen while the map is being panned or zoomed (the canvas
 * rides along with the overlay pane, keeping the frozen frame geographically
 * anchored) and the field is rebuilt once the view settles. Under
 * `prefers-reduced-motion` a single static frame of streaklines is drawn.
 *
 * @param {Array} spots - Spot objects
 * @param {function} getConditions - Returns wind conditions for a spot
 * @returns {L.Layer} Leaflet layer
 */
export function createWindParticleLayer(spots, getConditions) {
    const samples = [];
    if (Array.isArray(spots)) {
        spots.forEach(spot => {
            const sample = getWindSample(spot, getConditions);
            if (sample) {
                samples.push(sample);
            }
        });
    }

    const prefersReducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const WindParticleLayer = L.Layer.extend({
        onAdd: function(map) {
            this._canvas = L.DomUtil.create('canvas', 'wind-particle-layer leaflet-zoom-hide');
            this._ctx = this._canvas.getContext('2d');
            map.getPane('overlayPane').appendChild(this._canvas);

            map.on('moveend zoomend resize', this._restart, this);
            map.on('movestart zoomstart', this._freeze, this);

            this._restart();
        },

        onRemove: function(map) {
            this._freeze();
            map.off('moveend zoomend resize', this._restart, this);
            map.off('movestart zoomstart', this._freeze, this);

            if (this._canvas && this._canvas.parentNode) {
                this._canvas.parentNode.removeChild(this._canvas);
            }
            this._canvas = null;
            this._ctx = null;
        },

        // Stop the loop without touching the canvas: the drawn frame stays put
        // and is carried along by the overlay pane while the map moves.
        _freeze: function() {
            if (this._frame) {
                L.Util.cancelAnimFrame(this._frame);
                this._frame = null;
            }
            if (this._pendingRebuild) {
                L.Util.cancelAnimFrame(this._pendingRebuild);
                this._pendingRebuild = null;
            }
        },

        // A single gesture fires several view events (a zoom ends with both
        // 'zoomend' and 'moveend'), so the rebuild is deferred by a frame and
        // collapses into one.
        _restart: function() {
            this._freeze();
            this._pendingRebuild = L.Util.requestAnimFrame(this._rebuild, this);
        },

        // Re-measure, re-anchor, rebuild the field and refill the particles.
        _rebuild: function() {
            this._pendingRebuild = null;

            const map = this._map;
            if (!map || !this._canvas) {
                return;
            }

            const viewport = map.getSize();
            const margin = PARTICLE_CANVAS_MARGIN;
            const size = { x: viewport.x + margin * 2, y: viewport.y + margin * 2 };

            this._canvas.width = size.x;
            this._canvas.height = size.y;
            L.DomUtil.setPosition(this._canvas, map.containerPointToLayerPoint([-margin, -margin]));
            this._ctx.clearRect(0, 0, size.x, size.y);

            this._size = size;
            this._radius = windFieldRadius(map.getZoom());
            this._points = projectWindVectors(map, samples, size, margin, this._radius);
            if (this._points.length === 0) {
                this._particles = [];
                return;
            }

            this._field = buildWindField(this._points, size, this._radius);

            // The budget is per spot, so a zoomed-in view - where a single spot
            // spreads its field across the whole map - has to buy more particles
            // to stay as dense as a zoomed-out view full of them.
            const perSpot = PARTICLES_PER_SPOT * (this._radius / WIND_FIELD_MAX_DIST);
            const count = Math.max(
                PARTICLES_MIN,
                Math.min(PARTICLES_MAX, Math.round(this._points.length * perSpot))
            );
            this._particles = [];
            for (let i = 0; i < count; i++) {
                const particle = { x: 0, y: 0, age: 0 };
                respawnParticle(this._points, particle, this._radius);
                this._particles.push(particle);
            }

            if (prefersReducedMotion) {
                this._drawStaticFrame();
                return;
            }

            this._lastFrameTime = 0;
            this._frame = L.Util.requestAnimFrame(this._step, this);
        },

        _step: function() {
            if (!this._ctx || !this._field) {
                return;
            }

            // Keep the motion frame-rate independent; the clamp stops a long
            // stall (background tab, GC pause) from teleporting every particle.
            const now = performance.now();
            const elapsed = this._lastFrameTime ? now - this._lastFrameTime : 16.67;
            this._lastFrameTime = now;
            const dt = Math.min(Math.max(elapsed, 8), 50) / 16.67;

            this._fadeTrails();
            this._advance(dt, true);

            this._frame = L.Util.requestAnimFrame(this._step, this);
        },

        // Erase a slice of the previous frame instead of clearing it, which is
        // what leaves the comet-like trails behind the particles.
        _fadeTrails: function() {
            const ctx = this._ctx;
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = `rgba(0,0,0,${PARTICLE_TRAIL_FADE})`;
            ctx.fillRect(0, 0, this._size.x, this._size.y);
            ctx.globalCompositeOperation = 'source-over';
        },

        /**
         * Advance every particle one step and draw the segment it travelled.
         * @param {number} dt - Frame time in 60fps units
         * @param {boolean} allowRespawn - Whether exhausted particles are recycled
         */
        _advance: function(dt, allowRespawn) {
            const ctx = this._ctx;
            const sample = this._sampleOut || (this._sampleOut = [0, 0, 0]);

            ctx.lineCap = 'round';

            for (let i = 0; i < this._particles.length; i++) {
                const particle = this._particles[i];

                const inside = sampleWindField(this._field, particle.x, particle.y, sample);
                if (!inside || sample[2] < PARTICLE_MIN_FIELD || particle.age++ > PARTICLE_LIFE) {
                    if (allowRespawn) {
                        respawnParticle(this._points, particle, this._radius);
                    }
                    continue;
                }

                const x = particle.x + sample[0] * PARTICLE_SPEED * dt;
                const y = particle.y + sample[1] * PARTICLE_SPEED * dt;

                const speed = Math.sqrt(sample[0] * sample[0] + sample[1] * sample[1]);
                const rgb = windParticleColor(speed);
                // Fade with the field so particles dissolve at its edge rather
                // than stopping dead on an invisible boundary.
                const strength = Math.min(1, sample[2]);
                const alpha = (0.35 + 0.5 * strength).toFixed(3);
                const haloAlpha = (PARTICLE_HALO_ALPHA * strength).toFixed(3);

                // The same segment stroked twice: a dark halo first, the light
                // streak over it. The halo is what keeps the streaks readable on
                // a pale base map, where the colour wash alone is too light to
                // separate them; on the satellite map it barely shows.
                ctx.beginPath();
                ctx.moveTo(particle.x, particle.y);
                ctx.lineTo(x, y);

                ctx.lineWidth = PARTICLE_HALO_WIDTH;
                ctx.strokeStyle = `rgba(15,23,42,${haloAlpha})`;
                ctx.stroke();

                ctx.lineWidth = PARTICLE_WIDTH;
                ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
                ctx.stroke();

                particle.x = x;
                particle.y = y;
            }
        },

        // Reduced-motion fallback: draw the streaklines once, no animation.
        _drawStaticFrame: function() {
            for (let step = 0; step < PARTICLE_STATIC_STEPS; step++) {
                this._advance(1, false);
            }
        }
    });

    return new WindParticleLayer();
}

// SVG wind icon for the overlay switcher button.
const WIND_OVERLAY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12h15a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16h9a2.5 2.5 0 1 1-2.5 2.5"/></svg>';

/**
 * Create a Leaflet control that shows or hides the wind field overlay. A plain
 * on/off button rather than a dropdown, the same shape as the spot visibility
 * toggle next to it: the overlay only ever had one mode, so a menu of one asked
 * for two clicks to say what one click says.
 * @param {object} options - Configuration options
 * @param {function} options.isVisible - Returns whether the overlay is drawn
 * @param {function} options.onToggle - Callback with the new visibility
 * @param {string} [options.position='bottomleft'] - Control position
 * @returns {L.Control} Leaflet control instance
 */
export function createWindOverlayControl(options) {
    const {
        isVisible,
        onToggle,
        position = 'bottomleft'
    } = options;

    const WindOverlayControl = L.Control.extend({
        options: {
            position: position
        },

        onAdd: function() {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-wind-overlay');

            const button = L.DomUtil.create('button', 'layer-switcher-button', container);
            button.type = 'button';
            button.innerHTML = WIND_OVERLAY_ICON;

            const refresh = () => {
                const visible = isVisible();
                button.classList.toggle('active', visible);
                button.title = translations.t(visible ? 'windOverlayHide' : 'windOverlayShow');
                button.setAttribute('aria-pressed', visible ? 'true' : 'false');
            };
            refresh();

            L.DomEvent.on(button, 'click', function(e) {
                L.DomEvent.stopPropagation(e);
                onToggle(!isVisible());
                refresh();
            });

            L.DomEvent.disableClickPropagation(container);

            return container;
        }
    });

    return new WindOverlayControl();
}

// SVG map-pin icon for the spot visibility button.
const SPOTS_TOGGLE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>';

/**
 * Create a Leaflet control that shows or hides the spot markers and their
 * clusters. The wind overlay is a separate layer, so hiding the spots leaves
 * the wind field alone on the map - which is the point: the interpolated field
 * is easier to read once the markers stop covering it.
 * @param {object} options - Configuration options
 * @param {function} options.isVisible - Returns whether spots are shown
 * @param {function} options.onToggle - Callback with the new visibility
 * @param {string} [options.position='bottomleft'] - Control position
 * @returns {L.Control} Leaflet control instance
 */
export function createSpotsToggleControl(options) {
    const {
        isVisible,
        onToggle,
        position = 'bottomleft'
    } = options;

    const SpotsToggleControl = L.Control.extend({
        options: {
            position: position
        },

        onAdd: function() {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-spots-toggle');

            const button = L.DomUtil.create('button', 'layer-switcher-button', container);
            button.type = 'button';
            button.innerHTML = SPOTS_TOGGLE_ICON;

            const refresh = () => {
                const visible = isVisible();
                button.classList.toggle('active', visible);
                button.title = translations.t(visible ? 'mapSpotsHide' : 'mapSpotsShow');
                button.setAttribute('aria-pressed', visible ? 'true' : 'false');
            };
            refresh();

            L.DomEvent.on(button, 'click', function(e) {
                L.DomEvent.stopPropagation(e);
                onToggle(!isVisible());
                refresh();
            });

            L.DomEvent.disableClickPropagation(container);

            return container;
        }
    });

    return new SpotsToggleControl();
}

// ============================================================================
// FORECAST TIMELINE
// An hourly slider under the map. The wind overlays (field, arrows) and the spot
// markers all read their conditions through the selected step, so the whole map
// can be stepped forward through the forecast hour by hour instead of only ever
// showing what is happening right now.
// ============================================================================

const WEEKDAY_TRANSLATION_KEYS = ['daySun', 'dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat'];

const MONTH_TRANSLATION_KEYS = [
    'monthJan', 'monthFeb', 'monthMar', 'monthApr', 'monthMay', 'monthJun',
    'monthJul', 'monthAug', 'monthSep', 'monthOct', 'monthNov', 'monthDec'
];

// How far the slider under a map reaches, asked of /api/v1/wind and trimmed there
// to the hours the forecast actually holds. A phone gets the five days it has
// always stepped through - a longer grid crowds day marks into a strip that has no
// room for them, and triples what a cellular connection pays for. Anything wider
// walks the whole run Windguru publishes, roughly sixteen days.
export const TIMELINE_HOURS_COMPACT = 5 * 24;
export const TIMELINE_HOURS_FULL = 16 * 24;

// Marks under the slider name whole days rather than hours - one per hour would
// be an unreadable smear at this resolution. A day whose mark would land closer
// than a label's width to the one before it is dropped instead of printed on top
// of it; that happens to today, whose remaining hours start right next to "now",
// and to every other day of a sixteen-day grid in a narrow panel. Measuring the
// slider rather than counting steps is what lets the same grid show every day
// under a wide map and every second day beside a spot card.
const TIMELINE_TICK_MIN_GAP_PX = 46;

// Stands in when the slider is measured before it has been laid out (a map built
// behind a hidden tab) - narrow enough that the labels can't collide.
const TIMELINE_TICK_FALLBACK_WIDTH_PX = 480;

// Past a week the weekday names come round again, so the marks on a longer grid
// carry the day of the month to tell the two Saturdays apart.
const TIMELINE_TICK_DATE_AFTER_HOURS = 7 * 24;

// Hour each day is marked at: midday reads as "that day" better than midnight,
// and the nearest available hour is used when the grid doesn't reach it.
const TIMELINE_TICK_HOUR = 12;

// Every mounted timeline, so a language switch relabels them all in place - the
// slider outlives the re-renders that rebuild the rest of the page.
const mountedTimelines = new Set();

// SVG chevrons for the hour-by-hour step buttons
const TIMELINE_PREV_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
const TIMELINE_NEXT_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

/**
 * Hour label of a forecast timestamp, e.g. "14:00".
 * @param {Date} date - Parsed forecast date
 * @returns {string} Zero-padded hour
 */
function timelineHourLabel(date) {
    return `${String(date.getHours()).padStart(2, '0')}:00`;
}

/**
 * Whether two dates fall on the same calendar day.
 * @param {Date} a - First date
 * @param {Date} b - Second date
 * @returns {boolean} True when the day, month and year match
 */
function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear()
        && a.getMonth() === b.getMonth()
        && a.getDate() === b.getDate();
}

/**
 * Day part of a step label: "today", "tomorrow" or a weekday with its date.
 * @param {Date} date - Parsed forecast date
 * @param {function} translate - Key to localized label
 * @returns {string} Localized day label
 */
function timelineDayLabel(date, translate) {
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (isSameDay(date, today)) {
        return translate('dayToday');
    }
    if (isSameDay(date, tomorrow)) {
        return translate('dayTomorrow');
    }

    const weekday = translate(WEEKDAY_TRANSLATION_KEYS[date.getDay()]);
    const month = translate(MONTH_TRANSLATION_KEYS[date.getMonth()]);
    return `${weekday} ${date.getDate()} ${month}`;
}

/**
 * Pick the step that stands for each calendar day of the grid: the hour closest
 * to midday among the hours the grid actually holds for that day.
 * @param {Array<Date>} dates - Parsed grid hours, one per step from step 1
 * @returns {Array<{step:number, date:Date}>} One entry per day, in grid order
 */
function timelineDaySteps(dates) {
    const byDay = new Map();

    dates.forEach((date, index) => {
        const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        const distance = Math.abs(date.getHours() - TIMELINE_TICK_HOUR);
        const best = byDay.get(key);
        if (!best || distance < best.distance) {
            // Step 0 is "now", so grid hour i is step i + 1
            byDay.set(key, { step: index + 1, date, distance });
        }
    });

    return Array.from(byDay.values()).map(({ step, date }) => ({ step, date }));
}

/**
 * Create the forecast slider shown under a map.
 *
 * Steps run 0..hours.length: step 0 is "now" and every later step is one hour of
 * the shared forecast grid. Dragging the slider only moves its labels; the map is
 * rebuilt once the drag ends, so a swipe across the whole forecast doesn't repaint
 * the interpolated field a few hundred times over.
 *
 * @param {object} options - Configuration options
 * @param {HTMLElement} options.container - Element the slider is appended to
 * @param {Array<string>} options.hours - Forecast timestamps, one per hourly step
 * @param {number} [options.initialStep=0] - Step selected on creation
 * @param {function} [options.onChange] - Called with the new step once it settles
 * @param {function} [options.translate] - Key to localized label; defaults to the
 *   app's own dictionary, which the embed widget replaces with its own language
 * @returns {{element:HTMLElement, refreshLabels:function, destroy:function}|null}
 *   Null when there is nothing to step through
 */
export function createForecastTimeline(options) {
    const {
        container,
        hours,
        initialStep = 0,
        onChange = null,
        translate = translations.t
    } = options;

    const grid = Array.isArray(hours) ? hours : [];
    if (!container || grid.length < 1) {
        return null;
    }

    const dates = grid.map(hour => date.parseForecastDate(hour));
    const steps = grid.length;

    const clampStep = (value) => Math.max(0, Math.min(steps, Math.round(value) || 0));

    // `step` is what the labels show while dragging; `appliedStep` is the last
    // one the map was rebuilt for.
    let step = clampStep(initialStep);
    let appliedStep = step;

    const element = document.createElement('div');
    element.className = 'map-timeline';

    const head = document.createElement('div');
    head.className = 'map-timeline-head';

    const title = document.createElement('span');
    title.className = 'map-timeline-title';

    const value = document.createElement('span');
    value.className = 'map-timeline-value';

    // An hour out of a hundred-odd is not something anyone hits by dragging,
    // least of all on a phone, so the exact hour is reachable one step at a time.
    const prevButton = document.createElement('button');
    prevButton.type = 'button';
    prevButton.className = 'map-timeline-step';
    prevButton.innerHTML = TIMELINE_PREV_ICON;

    const nextButton = document.createElement('button');
    nextButton.type = 'button';
    nextButton.className = 'map-timeline-step';
    nextButton.innerHTML = TIMELINE_NEXT_ICON;

    const selection = document.createElement('div');
    selection.className = 'map-timeline-selection';
    selection.appendChild(prevButton);
    selection.appendChild(value);
    selection.appendChild(nextButton);

    head.appendChild(title);
    head.appendChild(selection);

    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'map-timeline-range';
    range.min = '0';
    range.max = String(steps);
    range.step = '1';
    range.value = String(step);

    const ticks = document.createElement('div');
    ticks.className = 'map-timeline-ticks';

    element.appendChild(head);
    element.appendChild(range);
    element.appendChild(ticks);
    container.appendChild(element);

    // "Now" plus one mark per day, dropping any that would print on top of the
    // one before it. The gap is measured against the slider as it now stands on
    // the page, so a long grid thins its marks only where the room runs out.
    const minGap = TIMELINE_TICK_MIN_GAP_PX / (ticks.clientWidth || TIMELINE_TICK_FALLBACK_WIDTH_PX);
    const tickSteps = [0];
    let lastPosition = 0;
    timelineDaySteps(dates).forEach(({ step: dayStep }) => {
        const position = dayStep / steps;
        if (position - lastPosition < minGap) {
            return;
        }
        tickSteps.push(dayStep);
        lastPosition = position;
    });

    const tickButtons = tickSteps.map(tickStep => {
        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = 'map-timeline-tick';
        tick.dataset.step = String(tickStep);
        // Sit each label under the slider position it selects rather than
        // spreading them evenly, which would drift off the thumb stops.
        tick.style.left = `${(tickStep / steps) * 100}%`;
        ticks.appendChild(tick);
        return tick;
    });

    /**
     * Full label for a step: "now", or the day and hour it points at.
     * @param {number} target - Timeline step
     * @returns {string} Localized label
     */
    const stepLabel = (target) => {
        if (target < 1) {
            return translate('timelineNow');
        }
        const stepDate = dates[target - 1];
        return `${timelineDayLabel(stepDate, translate)} ${timelineHourLabel(stepDate)}`;
    };

    /**
     * Short label under the slider: a weekday abbreviation - with the day of the
     * month once the grid runs past a week - or "now" for step 0.
     * @param {number} target - Timeline step
     * @returns {string} Localized label
     */
    const tickLabel = (target) => {
        if (target < 1) {
            return translate('timelineNow');
        }
        const tickDate = dates[target - 1];
        const weekday = translate(WEEKDAY_TRANSLATION_KEYS[tickDate.getDay()]);
        return steps > TIMELINE_TICK_DATE_AFTER_HOURS
            ? `${weekday} ${tickDate.getDate()}`
            : weekday;
    };

    const refreshLabels = () => {
        const selectedLabel = stepLabel(step);
        title.textContent = translate('timelineTitle');
        value.textContent = selectedLabel;
        range.setAttribute('aria-label', translate('timelineTitle'));
        range.setAttribute('aria-valuetext', selectedLabel);
        prevButton.title = translate('timelinePrevHour');
        prevButton.setAttribute('aria-label', translate('timelinePrevHour'));
        nextButton.title = translate('timelineNextHour');
        nextButton.setAttribute('aria-label', translate('timelineNextHour'));

        tickButtons.forEach(tick => {
            const tickStep = Number(tick.dataset.step);
            tick.textContent = tickLabel(tickStep);
            tick.title = stepLabel(tickStep);
            tick.classList.toggle('active', tickStep === step);
        });
    };

    const showStep = (nextStep) => {
        step = clampStep(nextStep);
        range.value = String(step);
        prevButton.disabled = step === 0;
        nextButton.disabled = step === steps;
        refreshLabels();
    };

    const commitStep = () => {
        if (step === appliedStep) {
            return;
        }
        appliedStep = step;
        if (typeof onChange === 'function') {
            onChange(step);
        }
    };

    const goToStep = (nextStep) => {
        showStep(nextStep);
        commitStep();
    };

    // Dragging only moves the labels; the map is rebuilt once the slider settles
    range.addEventListener('input', () => showStep(Number(range.value)));
    range.addEventListener('change', () => goToStep(Number(range.value)));

    prevButton.addEventListener('click', () => goToStep(step - 1));
    nextButton.addEventListener('click', () => goToStep(step + 1));

    tickButtons.forEach(tick => {
        tick.addEventListener('click', () => goToStep(Number(tick.dataset.step)));
    });

    showStep(step);

    const timeline = {
        element,
        refreshLabels,
        // Move the slider to a step chosen elsewhere (another slider sharing
        // its hour) without calling onChange - the caller repaints for it
        setStep: (nextStep) => {
            showStep(nextStep);
            appliedStep = step;
        },
        destroy: () => {
            mountedTimelines.delete(timeline);
            element.remove();
        }
    };

    mountedTimelines.add(timeline);
    return timeline;
}

/**
 * Update forecast timeline labels when language changes. Timelines whose markup
 * has been dropped from the page are forgotten on the way through.
 */
export function updateForecastTimelineLabels() {
    mountedTimelines.forEach(timeline => {
        if (!timeline.element.isConnected) {
            mountedTimelines.delete(timeline);
            return;
        }
        timeline.refreshLabels();
    });
}

/**
 * Update the wind overlay button tooltip when language changes. Like the spot
 * visibility button, its state lives in the 'active' class, so what it offers
 * to do next is read back from the page rather than passed in again.
 */
export function updateWindOverlayLabels() {
    document.querySelectorAll('.leaflet-control-wind-overlay .layer-switcher-button').forEach(button => {
        const visible = button.classList.contains('active');
        button.title = translations.t(visible ? 'windOverlayHide' : 'windOverlayShow');
    });
}

/**
 * Update the spot visibility button tooltip when language changes. The button
 * carries its own state in the 'active' class, so what it offers to do next is
 * read back from the page rather than passed in again.
 */
export function updateSpotsToggleLabels() {
    document.querySelectorAll('.leaflet-control-spots-toggle .layer-switcher-button').forEach(button => {
        const visible = button.classList.contains('active');
        button.title = translations.t(visible ? 'mapSpotsHide' : 'mapSpotsShow');
    });
}