// ============================================================================
// SPOT 3D VIEW
// A three.js scene of the few kilometres around a spot: real terrain (AWS
// Terrain Tiles, Terrarium encoding) draped with the same Esri satellite imagery
// the map tab shows, an animated water surface driven by the wind, and wind
// streaks flowing over it at the spot's current speed and direction.
//
// Desktop only - the spot page builds the tab only on the desktop layout.
// three.js is loaded from unpkg the first time the tab is opened (like d3 for
// the globe), so the spot page bundle does not carry it for everyone else.
// ============================================================================

import * as translations from './translations.js';
import * as weather from './weather.js';
import { windParticleColor } from './map.js';

const THREE_URL = 'https://unpkg.com/three@0.187.0/build/three.module.js';
const IMAGERY_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ELEVATION_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

// Imagery zoom and how many of its tiles the scene spans. At zoom 15 a tile is
// ~1.2 km at the equator, so the scene is ~8 km across - the spot, its beach
// and the water a session actually happens on.
const IMAGERY_ZOOM = 15;
const AREA_TILES = 7;
// Elevation is coarser (~10 m per pixel at zoom 14), which is plenty for terrain
const ELEVATION_ZOOM = 14;
const TILE_SIZE = 256;
const TERRAIN_SEGMENTS = 255;
const WATER_MASK_SIZE = 512;

// Real wind would crawl across a 6 km scene; streaks move this many times faster
const WIND_VISUAL_SPEEDUP = 22;
const STREAK_COUNT = 520;
const KNOTS_TO_MS = 0.5144;

const EARTH_CIRCUMFERENCE = 40075016.686;

const CARDINAL_DEGREES = {
    N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
    S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5
};

let threePromise = null;
let webglSupported = null;

function loadThree() {
    if (!threePromise) {
        const url = THREE_URL;
        threePromise = import(/* webpackIgnore: true */ url).catch(error => {
            threePromise = null;
            throw error;
        });
    }
    return threePromise;
}

/**
 * Whether the browser can render the scene at all. Checked once, before the tab
 * is offered, so a machine without WebGL never sees a tab that cannot work.
 * @returns {boolean}
 */
export function isSupported() {
    if (webglSupported === null) {
        try {
            const canvas = document.createElement('canvas');
            webglSupported = !!(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
        } catch {
            webglSupported = false;
        }
    }
    return webglSupported;
}

// ----------------------------------------------------------------------------
// Tiles
// ----------------------------------------------------------------------------

function lonToTileX(lon, zoom) {
    return (lon + 180) / 360 * 2 ** zoom;
}

function latToTileY(lat, zoom) {
    const rad = lat * Math.PI / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * 2 ** zoom;
}

function loadImage(url) {
    return new Promise(resolve => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        // A missing tile leaves a gap rather than failing the whole scene
        image.onerror = () => resolve(null);
        image.src = url;
    });
}

/**
 * Stitch the tiles covering a box (in tile units at `zoom`) into one canvas of
 * `pixels` x `pixels`, cropped exactly to the box.
 */
async function stitchTiles(template, zoom, box, pixels, smooth) {
    const tiles = [];
    const max = 2 ** zoom;
    for (let ty = Math.floor(box.minY); ty <= Math.floor(box.maxY - 1e-9); ty++) {
        for (let tx = Math.floor(box.minX); tx <= Math.floor(box.maxX - 1e-9); tx++) {
            if (ty < 0 || ty >= max) {
                continue;
            }
            const wrappedX = ((tx % max) + max) % max;
            const url = template.replace('{z}', zoom).replace('{x}', wrappedX).replace('{y}', ty);
            tiles.push(loadImage(url).then(image => ({ image, tx, ty })));
        }
    }

    const canvas = document.createElement('canvas');
    canvas.width = pixels;
    canvas.height = pixels;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = smooth;

    const scale = pixels / (box.maxX - box.minX);
    const loaded = await Promise.all(tiles);
    let drawn = 0;
    for (const { image, tx, ty } of loaded) {
        if (!image) {
            continue;
        }
        drawn++;
        ctx.drawImage(
            image,
            (tx - box.minX) * scale,
            (ty - box.minY) * scale,
            scale,
            scale
        );
    }
    return { canvas, ctx, drawn };
}

/**
 * Load a tile's exact RGB(A) bytes. Terrarium encodes a height in the colour of
 * a pixel (R * 256 + G + B / 256), so one unit off in red is 256 m off in height.
 * Reading the bytes back through a canvas is not safe: browsers with
 * fingerprinting protection (Brave, Helium, ungoogled-chromium, Firefox with
 * resistFingerprinting) add noise to getImageData, which turned every scene into
 * a field of spikes. So the PNG is decoded here, and no canvas ever sees it.
 * Falls back to the canvas for a PNG this decoder does not handle.
 */
async function loadPixels(url) {
    let bytes;
    try {
        const response = await fetch(url, { mode: 'cors' });
        if (!response.ok) {
            return null;
        }
        bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
        return null;
    }
    try {
        const decoded = await decodePng(bytes);
        if (decoded) {
            return decoded;
        }
    } catch (error) {
        console.warn('3D view: PNG decode failed, falling back to canvas', error);
    }
    return pixelsFromCanvas(bytes);
}

async function pixelsFromCanvas(bytes) {
    try {
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
            colorSpaceConversion: 'none',
            premultiplyAlpha: 'none'
        });
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        return { width: bitmap.width, height: bitmap.height, channels: 4, data };
    } catch {
        return null;
    }
}

/**
 * A minimal PNG decoder: 8-bit truecolour (RGB or RGBA), not interlaced - which
 * is what Terrarium tiles are. Anything else returns null.
 */
async function decodePng(bytes) {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 8 || signature.some((b, i) => bytes[i] !== b)) {
        return null;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let width = 0;
    let height = 0;
    let channels = 0;
    const idat = [];
    for (let offset = 8; offset + 8 <= bytes.length;) {
        const length = view.getUint32(offset);
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        const body = bytes.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
            width = view.getUint32(offset + 8);
            height = view.getUint32(offset + 12);
            const bitDepth = body[8];
            const colourType = body[9];
            const interlace = body[12];
            channels = colourType === 2 ? 3 : colourType === 6 ? 4 : 0;
            if (bitDepth !== 8 || channels === 0 || interlace !== 0) {
                return null;
            }
        } else if (type === 'IDAT') {
            idat.push(body);
        } else if (type === 'IEND') {
            break;
        }
        offset += 12 + length;
    }
    if (!width || !height || idat.length === 0) {
        return null;
    }

    const stream = new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const stride = width * channels;
    if (raw.length < (stride + 1) * height) {
        return null;
    }

    // Undo the per-row filters
    const data = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const source = y * (stride + 1) + 1;
        const row = y * stride;
        const previous = row - stride;
        for (let x = 0; x < stride; x++) {
            const value = raw[source + x];
            const left = x >= channels ? data[row + x - channels] : 0;
            const up = y > 0 ? data[previous + x] : 0;
            const upLeft = y > 0 && x >= channels ? data[previous + x - channels] : 0;
            let predicted;
            switch (filter) {
                case 0: predicted = 0; break;
                case 1: predicted = left; break;
                case 2: predicted = up; break;
                case 3: predicted = (left + up) >> 1; break;
                case 4: {
                    const p = left + up - upLeft;
                    const pa = Math.abs(p - left);
                    const pb = Math.abs(p - up);
                    const pc = Math.abs(p - upLeft);
                    predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
                    break;
                }
                default: return null;
            }
            data[row + x] = (value + predicted) & 0xff;
        }
    }
    return { width, height, channels, data };
}

/**
 * Load the Terrarium tiles covering a box and return its heights in metres on a
 * `size` x `size` grid, cropped exactly to the box.
 *
 * The encoded bytes must never be blended or touched: a mix of two encoded
 * pixels decodes to a height hundreds of metres off, which the terrain shows as
 * a cone. So each tile is decoded whole from its own bytes (`loadPixels`, no
 * canvas), laid out at integer offsets, and only the decoded heights are
 * resampled onto the box.
 */
async function loadHeights(template, zoom, box, size) {
    const max = 2 ** zoom;
    const minTx = Math.floor(box.minX);
    const minTy = Math.floor(box.minY);
    const maxTx = Math.floor(box.maxX - 1e-9);
    const maxTy = Math.floor(box.maxY - 1e-9);
    const columns = maxTx - minTx + 1;
    const rows = maxTy - minTy + 1;

    const tiles = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
            if (ty < 0 || ty >= max) {
                continue;
            }
            const wrappedX = ((tx % max) + max) % max;
            const url = template.replace('{z}', zoom).replace('{x}', wrappedX).replace('{y}', ty);
            tiles.push(loadPixels(url).then(pixels => ({ pixels, tx, ty })));
        }
    }

    const width = columns * TILE_SIZE;
    const height = rows * TILE_SIZE;
    // A missing tile reads as sea level rather than failing the whole scene
    const mosaic = new Float32Array(width * height);
    let drawn = 0;
    for (const { pixels, tx, ty } of await Promise.all(tiles)) {
        if (!pixels || pixels.width !== TILE_SIZE || pixels.height !== TILE_SIZE) {
            continue;
        }
        drawn++;
        const { data, channels } = pixels;
        const offsetX = (tx - minTx) * TILE_SIZE;
        const offsetY = (ty - minTy) * TILE_SIZE;
        for (let y = 0; y < TILE_SIZE; y++) {
            for (let x = 0; x < TILE_SIZE; x++) {
                const p = (y * TILE_SIZE + x) * channels;
                const opaque = channels < 4 || data[p + 3] === 255;
                mosaic[(offsetY + y) * width + offsetX + x] = opaque
                    ? (data[p] * 256 + data[p + 1] + data[p + 2] / 256) - 32768
                    : 0;
            }
        }
    }
    if (drawn === 0) {
        return { heights: new Float32Array(size * size), drawn };
    }

    despike(mosaic, width, height);

    // Bilinear resample of the decoded heights onto the box
    const heights = new Float32Array(size * size);
    const originX = (box.minX - minTx) * TILE_SIZE;
    const originY = (box.minY - minTy) * TILE_SIZE;
    const step = (box.maxX - box.minX) * TILE_SIZE / size;
    for (let py = 0; py < size; py++) {
        const v = Math.min(Math.max(originY + (py + 0.5) * step - 0.5, 0), height - 1);
        const y0 = Math.floor(v);
        const y1 = Math.min(y0 + 1, height - 1);
        const fy = v - y0;
        for (let px = 0; px < size; px++) {
            const u = Math.min(Math.max(originX + (px + 0.5) * step - 0.5, 0), width - 1);
            const x0 = Math.floor(u);
            const x1 = Math.min(x0 + 1, width - 1);
            const fx = u - x0;
            const top = mosaic[y0 * width + x0] * (1 - fx) + mosaic[y0 * width + x1] * fx;
            const bottom = mosaic[y1 * width + x0] * (1 - fx) + mosaic[y1 * width + x1] * fx;
            heights[py * size + px] = top * (1 - fy) + bottom * fy;
        }
    }
    return { heights, drawn };
}

// A pixel standing this far above (or sinking this far below) every one of its
// neighbours is a data artefact, not terrain: at ~10 m a pixel it would be a
// needle steeper than any real slope.
const SPIKE_THRESHOLD_METRES = 20;

/**
 * Flatten single-pixel spikes and pits - the source DEMs carry a few, and a
 * spike in the heights is a cone in the scene. Each one is replaced with the
 * mean of its neighbours.
 */
function despike(heights, width, height) {
    const source = heights.slice();
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const i = y * width + x;
            let min = Infinity;
            let max = -Infinity;
            let sum = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) {
                        continue;
                    }
                    const h = source[i + dy * width + dx];
                    min = Math.min(min, h);
                    max = Math.max(max, h);
                    sum += h;
                }
            }
            const h = source[i];
            if (h > max + SPIKE_THRESHOLD_METRES || h < min - SPIKE_THRESHOLD_METRES) {
                heights[i] = sum / 8;
            }
        }
    }
}

function createHeightSampler(heights, size, sceneSize) {
    const half = sceneSize / 2;
    return (x, z) => {
        const u = Math.min(Math.max((x + half) / sceneSize, 0), 1) * (size - 1);
        const v = Math.min(Math.max((z + half) / sceneSize, 0), 1) * (size - 1);
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);
        const x1 = Math.min(x0 + 1, size - 1);
        const y1 = Math.min(y0 + 1, size - 1);
        const fx = u - x0;
        const fy = v - y0;
        const top = heights[y0 * size + x0] * (1 - fx) + heights[y0 * size + x1] * fx;
        const bottom = heights[y1 * size + x0] * (1 - fx) + heights[y1 * size + x1] * fx;
        return top * (1 - fy) + bottom * fy;
    };
}

/**
 * Where the water surface sits. Terrarium carries bathymetry, so anything at or
 * below zero near the spot means the sea, whose surface is zero. Inland the DEM
 * flattens lakes to their surface, so the lowest point around the launch is it.
 */
function findWaterLevel(heightAt) {
    let min = Infinity;
    for (let r = 0; r <= 500; r += 50) {
        for (let a = 0; a < 16; a++) {
            const angle = a / 16 * Math.PI * 2;
            min = Math.min(min, heightAt(Math.cos(angle) * r, Math.sin(angle) * r));
        }
    }
    return min <= 1 ? 0 : min;
}

function smoothstep(edge0, edge1, x) {
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
    return t * t * (3 - 2 * t);
}

/**
 * Bake where the water is. Height alone would flood polders and coastal
 * lowlands, colour alone would turn shadows into lakes - so a pixel is water
 * when it is deep under the surface, or near the surface and looks like water.
 */
function bakeWaterMask(imageryCanvas, heightAt, sceneSize, level) {
    const size = WATER_MASK_SIZE;
    const sample = document.createElement('canvas');
    sample.width = size;
    sample.height = size;
    const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
    sampleCtx.drawImage(imageryCanvas, 0, 0, size, size);
    const pixels = sampleCtx.getImageData(0, 0, size, size);
    const data = pixels.data;

    for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
            const i = (py * size + px) * 4;
            const r = data[i] / 255;
            const g = data[i + 1] / 255;
            const b = data[i + 2] / 255;
            const x = ((px + 0.5) / size - 0.5) * sceneSize;
            const z = ((py + 0.5) / size - 0.5) * sceneSize;
            const h = heightAt(x, z);

            let water = 0;
            if (h < level - 3) {
                water = 1;
            } else if (h <= level + 1.5) {
                const lum = 0.3 * r + 0.59 * g + 0.11 * b;
                const looksLikeWater = smoothstep(-0.01, 0.07, b - r)
                    * (1 - smoothstep(0.55, 0.85, lum))
                    * (1 - smoothstep(0.05, 0.14, g - b));
                const flatAtSurface = Math.abs(h - level) < 0.4 ? 0.45 : 0;
                water = Math.min(1, looksLikeWater + flatAtSurface);
            }
            const value = Math.round(water * 255);
            data[i] = value;
            data[i + 1] = value;
            data[i + 2] = value;
            data[i + 3] = 255;
        }
    }
    sampleCtx.putImageData(pixels, 0, 0);

    const mask = document.createElement('canvas');
    mask.width = size;
    mask.height = size;
    const maskCtx = mask.getContext('2d');
    maskCtx.filter = 'blur(1.5px)';
    maskCtx.drawImage(sample, 0, 0);
    return mask;
}

// ----------------------------------------------------------------------------
// Sun
// ----------------------------------------------------------------------------

/**
 * The real sun azimuth for the spot right now, with its elevation held in a
 * flattering range: at night the scene still needs light, and a noon sun
 * straight overhead flattens the terrain.
 */
function sunDirection(lat, lon, now = new Date()) {
    const dayOfYear = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
        - Date.UTC(now.getUTCFullYear(), 0, 0)) / 86400000;
    const declination = -23.44 * Math.cos(2 * Math.PI / 365 * (dayOfYear + 10)) * Math.PI / 180;
    const solarHours = now.getUTCHours() + now.getUTCMinutes() / 60 + lon / 15;
    const hourAngle = (solarHours - 12) * 15 * Math.PI / 180;
    const latRad = lat * Math.PI / 180;

    const sinElevation = Math.sin(latRad) * Math.sin(declination)
        + Math.cos(latRad) * Math.cos(declination) * Math.cos(hourAngle);
    const elevation = Math.asin(Math.min(Math.max(sinElevation, -1), 1));
    let azimuth = Math.atan2(
        Math.sin(hourAngle),
        Math.cos(hourAngle) * Math.sin(latRad) - Math.tan(declination) * Math.cos(latRad)
    ) + Math.PI;

    if (elevation <= 0) {
        // Night: keep the afternoon sun of the right hemisphere
        azimuth = lat >= 0 ? 225 * Math.PI / 180 : 315 * Math.PI / 180;
    }
    const clamped = Math.min(Math.max(elevation, 16 * Math.PI / 180), 50 * Math.PI / 180);

    // World: x east, z south, y up. Azimuth is clockwise from north.
    return {
        x: Math.sin(azimuth) * Math.cos(clamped),
        y: Math.sin(clamped),
        z: -Math.cos(azimuth) * Math.cos(clamped),
        azimuth
    };
}

// ----------------------------------------------------------------------------
// Shaders
// ----------------------------------------------------------------------------

const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir;
vec3 skyColor(vec3 dir) {
    float y = max(dir.y, 0.0);
    vec3 zenith = vec3(0.10, 0.28, 0.62);
    vec3 horizon = vec3(0.62, 0.74, 0.86);
    vec3 col = mix(horizon, zenith, pow(y, 0.45));
    float s = max(dot(normalize(dir), uSunDir), 0.0);
    col += vec3(1.0, 0.82, 0.58) * (pow(s, 6.0) * 0.22 + pow(s, 80.0) * 0.6);
    col += vec3(1.0, 0.95, 0.85) * smoothstep(0.9993, 0.9997, s) * 8.0;
    return col;
}
`;

// Fog towards the sky colour, and a soft circular edge to the tile block so the
// scene ends in haze instead of a cut-out square
const FADE_GLSL = /* glsl */`
uniform float uHalf;
uniform float uFogDensity;
vec3 applyHaze(vec3 col, vec3 world) {
    vec3 toPoint = world - cameraPosition;
    float dist = length(toPoint);
    float fog = 1.0 - exp(-dist * uFogDensity);
    float edge = smoothstep(0.72, 0.98, length(world.xz) / uHalf);
    vec3 sky = skyColor(normalize(vec3(toPoint.x, max(toPoint.y, 0.0) * 0.2, toPoint.z)));
    return mix(col, sky, clamp(max(edge, fog * 0.55), 0.0, 1.0));
}
`;

const SKY_VERTEX = /* glsl */`
varying vec3 vDir;
void main() {
    vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
    vec4 pos = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    gl_Position = pos.xyww;
}
`;

const SKY_FRAGMENT = /* glsl */`
varying vec3 vDir;
${SKY_GLSL}
void main() {
    gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

const TERRAIN_VERTEX = /* glsl */`
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
    vUv = uv;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const TERRAIN_FRAGMENT = /* glsl */`
uniform sampler2D uImagery;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
${SKY_GLSL}
${FADE_GLSL}
void main() {
    if (length(vWorld.xz) > uHalf) discard;
    vec3 albedo = texture2D(uImagery, vUv).rgb;
    // The imagery already carries its own shading, so the sun only adds relief
    float light = 0.62 + 0.55 * max(dot(normalize(vNormal), uSunDir), 0.0);
    vec3 col = albedo * light * 1.1;
    gl_FragColor = vec4(applyHaze(col, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

const WATER_VERTEX = /* glsl */`
varying vec3 vWorld;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const WATER_FRAGMENT = /* glsl */`
uniform sampler2D uImagery;
uniform sampler2D uMask;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uSteepness;
uniform float uFoam;
uniform float uSize;
varying vec3 vWorld;
${SKY_GLSL}
${FADE_GLSL}

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

vec2 rotate(vec2 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}

// Slope of a sum of deep-water waves running roughly downwind. Each wave fades
// out once it is smaller than a pixel, so distant water does not shimmer.
vec2 waveSlope(vec2 p, float footprint) {
    vec2 slope = vec2(0.0);
    for (int i = 0; i < 10; i++) {
        float fi = float(i);
        float spread = (hash(vec2(fi, 3.7)) - 0.5) * 1.3;
        vec2 dir = rotate(uWindDir, spread);
        float wavelength = 70.0 * pow(0.7, fi);
        float k = 6.2831853 / wavelength;
        float speed = sqrt(9.81 / k);
        float phase = k * dot(dir, p) - k * speed * uTime + hash(vec2(fi, 9.1)) * 6.2831853;
        float fade = 1.0 - smoothstep(wavelength * 0.15, wavelength * 0.5, footprint);
        slope += dir * cos(phase) * uSteepness * fade;
    }
    return slope;
}

void main() {
    if (length(vWorld.xz) > uHalf) discard;
    vec2 uv = vec2(vWorld.x / uSize + 0.5, 0.5 - vWorld.z / uSize);
    float mask = texture2D(uMask, uv).r;
    if (mask < 0.02) discard;

    vec2 p = vWorld.xz;
    float footprint = length(fwidth(p));
    vec2 slope = waveSlope(p, footprint);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec3 viewDir = normalize(cameraPosition - vWorld);
    vec3 r = reflect(-viewDir, n);
    r.y = abs(r.y);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, viewDir), 0.0), 5.0);

    // The colour under the surface is the satellite photo's own: shallow
    // lagoons stay turquoise, deep water stays dark
    vec3 base = texture2D(uImagery, uv).rgb * 0.92;
    vec3 col = mix(base, skyColor(r), clamp(fresnel * 0.85, 0.0, 1.0));
    float sun = pow(max(dot(r, uSunDir), 0.0), 350.0);
    col += vec3(1.0, 0.92, 0.8) * sun * 5.0;

    // Whitecaps once it blows hard, drifting downwind
    vec2 foamP = p / 14.0 - uWindDir * uTime * 0.35;
    float foam = smoothstep(0.78, 0.95, noise(foamP) * 0.65 + noise(foamP * 2.3 + 7.0) * 0.35);
    foam *= uFoam * (1.0 - smoothstep(3.0, 12.0, footprint));
    col = mix(col, vec3(0.92, 0.95, 0.97), foam * 0.75);

    gl_FragColor = vec4(applyHaze(col, vWorld), mask);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// Wind
// ----------------------------------------------------------------------------

function directionToDegrees(direction) {
    if (!direction) {
        return null;
    }
    const key = String(direction).trim().toUpperCase();
    return key in CARDINAL_DEGREES ? CARDINAL_DEGREES[key] : null;
}

function readWind(spot, getConditions = weather.getWindConditions) {
    const conditions = spot ? getConditions(spot) : null;
    if (!conditions) {
        return null;
    }
    const fromDeg = directionToDegrees(conditions.direction);
    if (fromDeg === null) {
        return null;
    }
    const rad = fromDeg * Math.PI / 180;
    return {
        kt: conditions.wind,
        // A forecast hour can come without gusts; the streaks and the HUD then
        // fall back to the mean wind rather than carrying a NaN around
        gusts: Number.isFinite(conditions.gusts) ? conditions.gusts : conditions.wind,
        direction: conditions.direction,
        fromDeg,
        isCurrent: conditions.isCurrent,
        // Downwind in world space (x east, z south)
        dirX: -Math.sin(rad),
        dirZ: Math.cos(rad)
    };
}

// ----------------------------------------------------------------------------
// HUD
// ----------------------------------------------------------------------------

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

function buildHud(container, onReset) {
    const hud = {
        loading: el('div', 'spot-3d-loading', translations.t('view3dLoading')),
        wind: el('div', 'spot-3d-wind'),
        hint: el('div', 'spot-3d-hint', translations.t('view3dHint')),
        reset: el('button', 'spot-3d-reset', translations.t('view3dReset')),
        credits: el('div', 'spot-3d-credits', 'Imagery © Esri · Elevation © AWS Terrain Tiles')
    };
    hud.reset.type = 'button';
    hud.reset.addEventListener('click', onReset);
    hud.wind.hidden = true;
    container.append(hud.loading, hud.wind, hud.hint, hud.reset, hud.credits);
    return hud;
}

function renderWindHud(hud, wind) {
    hud.hint.textContent = translations.t('view3dHint');
    hud.reset.textContent = translations.t('view3dReset');
    hud.reset.title = translations.t('view3dReset');
    if (!wind) {
        hud.wind.hidden = false;
        hud.wind.innerHTML = '';
        hud.wind.append(el('span', 'spot-3d-wind-source', translations.t('view3dNoWind')));
        return;
    }
    hud.wind.hidden = false;
    hud.wind.innerHTML = '';
    const arrow = el('span', 'spot-3d-wind-arrow', '↓');
    arrow.style.transform = `rotate(${wind.fromDeg}deg)`;
    const speed = el('span', `spot-3d-wind-speed ${weather.getWindClass(wind.kt)}`, `${Math.round(wind.kt)}`);
    const unit = el('span', 'spot-3d-wind-unit', `kts · ${translations.t('view3dGusts')} ${Math.round(wind.gusts)} · ${wind.direction}`);
    const source = el('span', 'spot-3d-wind-source', translations.t(wind.isCurrent ? 'view3dLive' : 'view3dForecast'));
    hud.wind.append(arrow, speed, unit, source);
}

// ----------------------------------------------------------------------------
// The view
// ----------------------------------------------------------------------------

/**
 * Build the 3D view of a spot inside `container`.
 * @param {HTMLElement} container - Element the canvas and HUD go into
 * @param {object} spot - Spot carrying coordinates and conditions
 * @param {object} [options]
 * @param {function(object): object|null} [options.getConditions] - Conditions the
 *   scene shows for a spot; the page passes one that follows its forecast slider.
 *   Defaults to the spot's live (or current forecast) reading
 * @param {boolean} [options.zoomAfterClick] - Leave the wheel to the page until the
 *   scene is clicked, and again once the pointer leaves it
 * @returns {{update: function(object), refresh: function(), resize: function(), dispose: function(), isConnected: function(): boolean}}
 */
export function create(container, spot, options = {}) {
    const getConditions = typeof options.getConditions === 'function'
        ? options.getConditions
        : weather.getWindConditions;
    let disposed = false;
    let currentSpot = spot;
    let wind = readWind(spot, getConditions);
    let scene = null;

    const hud = buildHud(container, () => scene && scene.resetView());

    const view = {
        update(nextSpot) {
            currentSpot = nextSpot;
            wind = readWind(nextSpot, getConditions);
            renderWindHud(hud, wind);
            if (scene) {
                scene.setWind(wind);
            }
        },
        // Re-read the wind for the spot already shown - the forecast slider
        // moved, the spot did not
        refresh() {
            view.update(currentSpot);
        },
        resize() {
            if (scene) {
                scene.resize();
            }
        },
        dispose() {
            disposed = true;
            if (scene) {
                scene.dispose();
                scene = null;
            }
        },
        isConnected() {
            return container.isConnected;
        }
    };

    loadThree()
        .then(THREE => buildScene(THREE, container, spot, wind, options.zoomAfterClick === true))
        .then(built => {
            if (disposed) {
                built.dispose();
                return;
            }
            scene = built;
            hud.loading.remove();
            renderWindHud(hud, wind);
        })
        .catch(error => {
            console.error('3D view failed', error);
            hud.loading.textContent = translations.t('view3dError');
            hud.loading.classList.add('error');
        });

    return view;
}

async function buildScene(THREE, container, spot, initialWind, zoomAfterClick) {
    const lat = Number(spot.coordinates.lat);
    const lon = Number(spot.coordinates.lon);

    // ---- Geography -------------------------------------------------------
    const centerX = lonToTileX(lon, IMAGERY_ZOOM);
    const centerY = latToTileY(lat, IMAGERY_ZOOM);
    const halfTiles = AREA_TILES / 2;
    const imageryBox = {
        minX: centerX - halfTiles, maxX: centerX + halfTiles,
        minY: centerY - halfTiles, maxY: centerY + halfTiles
    };
    const zoomRatio = 2 ** (IMAGERY_ZOOM - ELEVATION_ZOOM);
    const elevationBox = {
        minX: imageryBox.minX / zoomRatio, maxX: imageryBox.maxX / zoomRatio,
        minY: imageryBox.minY / zoomRatio, maxY: imageryBox.maxY / zoomRatio
    };
    const metresPerTile = EARTH_CIRCUMFERENCE * Math.cos(lat * Math.PI / 180) / 2 ** IMAGERY_ZOOM;
    const sceneSize = metresPerTile * AREA_TILES;
    const half = sceneSize / 2;
    const elevationPixels = Math.round(TILE_SIZE * AREA_TILES / zoomRatio);

    const [imagery, elevation] = await Promise.all([
        stitchTiles(IMAGERY_URL, IMAGERY_ZOOM, imageryBox, TILE_SIZE * AREA_TILES, true),
        loadHeights(ELEVATION_URL, ELEVATION_ZOOM, elevationBox, elevationPixels)
    ]);
    if (imagery.drawn === 0) {
        throw new Error('No imagery tiles');
    }

    const heightAt = createHeightSampler(elevation.heights, elevationPixels, sceneSize);
    const level = findWaterLevel(heightAt);
    const waterMask = bakeWaterMask(imagery.canvas, heightAt, sceneSize, level);

    // ---- Renderer --------------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'spot-3d-canvas';
    container.prepend(renderer.domElement);

    const threeScene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 5, 60000);

    const sun = sunDirection(lat, lon);
    const sunDir = new THREE.Vector3(sun.x, sun.y, sun.z).normalize();
    const sharedUniforms = {
        uSunDir: { value: sunDir },
        uHalf: { value: half },
        uFogDensity: { value: 1 / (sceneSize * 1.2) }
    };

    // ---- Sky -------------------------------------------------------------
    const skyGeometry = new THREE.SphereGeometry(30000, 32, 16);
    const skyMaterial = new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: { uSunDir: sharedUniforms.uSunDir },
        side: THREE.BackSide,
        depthWrite: false
    });
    const sky = new THREE.Mesh(skyGeometry, skyMaterial);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    threeScene.add(sky);

    // ---- Terrain ---------------------------------------------------------
    const imageryTexture = new THREE.CanvasTexture(imagery.canvas);
    imageryTexture.colorSpace = THREE.SRGBColorSpace;
    imageryTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const terrainGeometry = new THREE.PlaneGeometry(sceneSize, sceneSize, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    terrainGeometry.rotateX(-Math.PI / 2);
    const positions = terrainGeometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        let h = heightAt(x, z);
        // Lakes are flat in the DEM, exactly at the water level - drop them
        // under the surface so the two never fight over the same depth
        if (h <= level + 0.3) {
            h = Math.min(h, level - 2);
        }
        positions.setY(i, h);
    }
    terrainGeometry.computeVertexNormals();
    const terrainMaterial = new THREE.ShaderMaterial({
        vertexShader: TERRAIN_VERTEX,
        fragmentShader: TERRAIN_FRAGMENT,
        uniforms: { ...sharedUniforms, uImagery: { value: imageryTexture } }
    });
    const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
    threeScene.add(terrain);

    // ---- Water -----------------------------------------------------------
    const maskTexture = new THREE.CanvasTexture(waterMask);
    const waterUniforms = {
        ...sharedUniforms,
        uImagery: { value: imageryTexture },
        uMask: { value: maskTexture },
        uTime: { value: 0 },
        uWindDir: { value: new THREE.Vector2(0, 1) },
        uSteepness: { value: 0.03 },
        uFoam: { value: 0 },
        uSize: { value: sceneSize }
    };
    const waterGeometry = new THREE.PlaneGeometry(sceneSize, sceneSize, 1, 1);
    waterGeometry.rotateX(-Math.PI / 2);
    const waterMaterial = new THREE.ShaderMaterial({
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        uniforms: waterUniforms,
        transparent: true,
        depthWrite: false
    });
    const water = new THREE.Mesh(waterGeometry, waterMaterial);
    water.position.y = level;
    water.renderOrder = 1;
    threeScene.add(water);

    // ---- Spot marker -----------------------------------------------------
    const surfaceAtSpot = Math.max(heightAt(0, 0), level);
    const markerGroup = new THREE.Group();
    const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xff7a3d, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(34, 44, 48), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = surfaceAtSpot + 1.5;
    ring.renderOrder = 2;
    const poleMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    const poleGeometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, surfaceAtSpot, 0),
        new THREE.Vector3(0, surfaceAtSpot + 140, 0)
    ]);
    const pole = new THREE.Line(poleGeometry, poleMaterial);
    const headMaterial = new THREE.MeshBasicMaterial({ color: 0xff7a3d });
    const head = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12), headMaterial);
    head.position.y = surfaceAtSpot + 140;
    markerGroup.add(ring, pole, head);
    threeScene.add(markerGroup);

    // ---- Wind streaks ----------------------------------------------------
    const streakPositions = new Float32Array(STREAK_COUNT * 2 * 3);
    const streakColors = new Float32Array(STREAK_COUNT * 2 * 4);
    const streakGeometry = new THREE.BufferGeometry();
    streakGeometry.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3).setUsage(THREE.DynamicDrawUsage));
    streakGeometry.setAttribute('color', new THREE.BufferAttribute(streakColors, 4).setUsage(THREE.DynamicDrawUsage));
    const streakMaterial = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
    const streaks = new THREE.LineSegments(streakGeometry, streakMaterial);
    streaks.frustumCulled = false;
    streaks.renderOrder = 3;
    threeScene.add(streaks);

    const particles = Array.from({ length: STREAK_COUNT }, () => ({
        x: 0, z: 0, lift: 0, age: 0, life: 1, jitter: 1, phase: 0
    }));
    const spawnRadius = half * 0.9;
    const respawn = (particle, anywhere) => {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random()) * spawnRadius;
        particle.x = Math.cos(angle) * radius;
        particle.z = Math.sin(angle) * radius;
        particle.lift = 4 + Math.random() ** 3 * 70;
        particle.life = 2.5 + Math.random() * 3.5;
        particle.age = anywhere ? Math.random() * particle.life : 0;
        particle.jitter = 0.8 + Math.random() * 0.4;
        particle.phase = Math.random() * Math.PI * 2;
    };
    particles.forEach(particle => respawn(particle, true));

    let streakColor = [1, 1, 1];
    const setWind = (nextWind) => {
        if (nextWind) {
            const kt = Math.max(nextWind.kt, 0);
            waterUniforms.uWindDir.value.set(nextWind.dirX, nextWind.dirZ);
            waterUniforms.uSteepness.value = 0.015 + Math.min(kt, 35) / 35 * 0.14;
            waterUniforms.uFoam.value = smoothstep(15, 28, kt);
            const rgb = windParticleColor(kt);
            // Pale, so the streaks read as air rather than paint
            streakColor = rgb.map(c => 0.55 + c / 255 * 0.45);
        } else {
            waterUniforms.uSteepness.value = 0.02;
            waterUniforms.uFoam.value = 0;
        }
        streaks.visible = !!nextWind && nextWind.kt >= 1;
        windState = nextWind;
    };
    let windState = null;
    setWind(initialWind);

    const surfaceAt = (x, z) => Math.max(heightAt(x, z), level);

    const updateStreaks = (dt, time) => {
        if (!windState || !streaks.visible) {
            return;
        }
        const base = windState.kt * KNOTS_TO_MS * WIND_VISUAL_SPEEDUP;
        const gustRange = Math.max(windState.gusts - windState.kt, 0) * KNOTS_TO_MS * WIND_VISUAL_SPEEDUP;
        const dx = windState.dirX;
        const dz = windState.dirZ;
        const tailLength = Math.min(30 + base * 0.3, 260);

        for (let i = 0; i < STREAK_COUNT; i++) {
            const particle = particles[i];
            particle.age += dt;
            const along = particle.x * dx + particle.z * dz;
            // Gusts roll through as bands moving downwind
            const gust = 0.5 + 0.5 * Math.sin(along / 380 - time * 1.3 + particle.phase * 0.2);
            const speed = (base + gustRange * gust) * particle.jitter;
            const wobble = Math.sin(time * 1.7 + particle.phase) * 0.12;
            particle.x += (dx - dz * wobble) * speed * dt;
            particle.z += (dz + dx * wobble) * speed * dt;

            if (particle.age > particle.life || particle.x * particle.x + particle.z * particle.z > half * half) {
                respawn(particle, false);
            }

            const headY = surfaceAt(particle.x, particle.z) + particle.lift;
            const tailX = particle.x - dx * tailLength * particle.jitter;
            const tailZ = particle.z - dz * tailLength * particle.jitter;
            const tailY = surfaceAt(tailX, tailZ) + particle.lift;

            const p = i * 6;
            streakPositions[p] = tailX;
            streakPositions[p + 1] = tailY;
            streakPositions[p + 2] = tailZ;
            streakPositions[p + 3] = particle.x;
            streakPositions[p + 4] = headY;
            streakPositions[p + 5] = particle.z;

            const lifeT = particle.age / particle.life;
            const fade = Math.min(lifeT * 4, 1) * Math.min((1 - lifeT) * 4, 1);
            const alpha = fade * (0.12 + gust * 0.28);
            const c = i * 8;
            streakColors[c] = streakColor[0];
            streakColors[c + 1] = streakColor[1];
            streakColors[c + 2] = streakColor[2];
            streakColors[c + 3] = 0;
            streakColors[c + 4] = streakColor[0];
            streakColors[c + 5] = streakColor[1];
            streakColors[c + 6] = streakColor[2];
            streakColors[c + 7] = alpha;
        }
        streakGeometry.attributes.position.needsUpdate = true;
        streakGeometry.attributes.color.needsUpdate = true;
    };

    // ---- Camera controls -------------------------------------------------
    // Spherical orbit around a target on the water: drag to turn, right-drag
    // (or shift-drag) to pan, wheel to zoom - with a little inertia.
    const minRadius = 250;
    const maxRadius = sceneSize * 0.85;
    const defaultView = () => ({
        // Look towards the sun, so the water catches its glint
        theta: sun.azimuth + Math.PI + 0.6,
        phi: 1.12,
        radius: sceneSize * 0.3,
        target: new THREE.Vector3(0, level, 0)
    });
    let orbit = defaultView();
    let velocity = { theta: 0, phi: 0 };
    let idleSpin = true;

    const applyCamera = () => {
        const sinPhi = Math.sin(orbit.phi);
        // theta is a bearing: 0 puts the camera north of the target
        const offset = new THREE.Vector3(
            orbit.radius * sinPhi * Math.sin(orbit.theta),
            orbit.radius * Math.cos(orbit.phi),
            -orbit.radius * sinPhi * Math.cos(orbit.theta)
        );
        camera.position.copy(orbit.target).add(offset);
        const ground = surfaceAt(camera.position.x, camera.position.z) + 40;
        if (camera.position.y < ground) {
            camera.position.y = ground;
        }
        camera.lookAt(orbit.target);
    };

    const canvas = renderer.domElement;
    let drag = null;
    let wheelZooms = !zoomAfterClick;
    const onPointerLeave = () => { wheelZooms = !zoomAfterClick; };
    const onPointerDown = (event) => {
        idleSpin = false;
        wheelZooms = true;
        drag = {
            x: event.clientX,
            y: event.clientY,
            pan: event.button === 2 || event.shiftKey
        };
        canvas.setPointerCapture(event.pointerId);
        container.classList.add('dragging');
    };
    const onPointerMove = (event) => {
        if (!drag) {
            return;
        }
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (drag.pan) {
            const scale = orbit.radius / canvas.clientHeight;
            // The ground follows the cursor
            const right = new THREE.Vector3(-Math.cos(orbit.theta), 0, -Math.sin(orbit.theta));
            const forward = new THREE.Vector3(-Math.sin(orbit.theta), 0, Math.cos(orbit.theta));
            orbit.target.addScaledVector(right, -dx * scale);
            orbit.target.addScaledVector(forward, dy * scale);
            const limit = half * 0.6;
            const distance = Math.hypot(orbit.target.x, orbit.target.z);
            if (distance > limit) {
                orbit.target.x *= limit / distance;
                orbit.target.z *= limit / distance;
            }
            orbit.target.y = surfaceAt(orbit.target.x, orbit.target.z);
        } else {
            velocity.theta = -dx * 0.005;
            velocity.phi = -dy * 0.004;
        }
    };
    const onPointerUp = (event) => {
        drag = null;
        if (canvas.hasPointerCapture(event.pointerId)) {
            canvas.releasePointerCapture(event.pointerId);
        }
        container.classList.remove('dragging');
    };
    const onWheel = (event) => {
        if (!wheelZooms) {
            return;
        }
        event.preventDefault();
        idleSpin = false;
        orbit.radius = Math.min(Math.max(orbit.radius * Math.exp(event.deltaY * 0.001), minRadius), maxRadius);
    };
    const onContextMenu = (event) => event.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);

    // ---- Loop ------------------------------------------------------------
    const resize = () => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width === 0 || height === 0) {
            return;
        }
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    let onScreen = true;
    const screenObserver = new IntersectionObserver(entries => {
        onScreen = entries[entries.length - 1].isIntersecting;
    });
    screenObserver.observe(container);

    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    const tick = (now) => {
        frame = requestAnimationFrame(tick);
        const dt = Math.min((now - last) / 1000, 0.1);
        last = now;
        // Nothing to draw while the tab is hidden, the panel is not showing or is
        // scrolled away, or the page is in the background
        if (document.hidden || !onScreen || !container.isConnected || container.offsetParent === null) {
            return;
        }
        elapsed += dt;

        if (idleSpin) {
            orbit.theta += dt * 0.035;
        }
        orbit.theta += velocity.theta;
        orbit.phi = Math.min(Math.max(orbit.phi + velocity.phi, 0.25), 1.42);
        const damping = drag ? 0 : Math.pow(0.0025, dt);
        velocity.theta *= damping;
        velocity.phi *= damping;

        applyCamera();
        waterUniforms.uTime.value = elapsed;
        const pulse = 1 + 0.25 * Math.sin(elapsed * 3);
        ring.scale.setScalar(pulse * Math.max(orbit.radius / 1800, 0.5));
        ringMaterial.opacity = 0.55 + 0.35 * Math.cos(elapsed * 3);
        updateStreaks(dt, elapsed);
        renderer.render(threeScene, camera);
    };
    frame = requestAnimationFrame(tick);

    return {
        setWind,
        resize,
        resetView() {
            orbit = defaultView();
            velocity = { theta: 0, phi: 0 };
        },
        dispose() {
            cancelAnimationFrame(frame);
            resizeObserver.disconnect();
            screenObserver.disconnect();
            canvas.removeEventListener('pointerdown', onPointerDown);
            canvas.removeEventListener('pointermove', onPointerMove);
            canvas.removeEventListener('pointerup', onPointerUp);
            canvas.removeEventListener('pointercancel', onPointerUp);
            canvas.removeEventListener('pointerleave', onPointerLeave);
            canvas.removeEventListener('wheel', onWheel);
            canvas.removeEventListener('contextmenu', onContextMenu);
            threeScene.traverse(object => {
                if (object.geometry) {
                    object.geometry.dispose();
                }
                if (object.material) {
                    object.material.dispose();
                }
            });
            imageryTexture.dispose();
            maskTexture.dispose();
            renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
        }
    };
}
