// ============================================================================
// WIND CLIMATE
// A Leaflet layer with the average wind of a month over the whole world: a
// colour wash for its speed and particles for its direction, in the colours of
// the wind map. Unlike there, the wind comes from a regular grid
// (data/windClimate.json, see docs/ARTICLES.md) and covers the sea everywhere.
// ============================================================================

import {
    PARTICLE_HALO_ALPHA, PARTICLE_HALO_WIDTH, PARTICLE_LIFE, PARTICLE_SPEED, PARTICLE_STATIC_STEPS,
    PARTICLE_TRAIL_FADE, PARTICLE_WIDTH, PARTICLES_MAX, windFieldColor, windParticleColor
} from './map.js';

// Pixels of the map per pixel of the wash: the grid is far coarser than this
const WASH_STEP = 4;
const WASH_ALPHA = 150;
const PIXELS_PER_PARTICLE = 420;

/**
 * Reads the grid between its points.
 * @returns {number} The value, NaN north or south of the grid
 */
export function sampleGrid(climate, values, lat, lon) {
    const row = (climate.north - lat) / climate.step;
    if (row < 0 || row > climate.rows - 1) {
        return NaN;
    }
    const column = ((((lon - climate.west) % 360) + 360) % 360) / climate.step;
    const top = Math.min(Math.floor(row), climate.rows - 2);
    const left = Math.floor(column) % climate.columns;
    const right = (left + 1) % climate.columns;
    const down = row - top;
    const across = column - Math.floor(column);
    const at = (r, c) => values[r * climate.columns + c];
    return (at(top, left) * (1 - across) + at(top, right) * across) * (1 - down)
        + (at(top + 1, left) * (1 - across) + at(top + 1, right) * across) * down;
}

/**
 * @param {object} climate - the content of data/windClimate.json
 * @param {number} month - 0 for January
 * @returns {L.Layer} Layer with setMonth(month) and setRunning(isRunning)
 */
export function createWindClimateLayer(climate, month) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const WindClimateLayer = L.Layer.extend({
        onAdd(map) {
            this._month = climate.months[month];
            this._running = true;
            [this._wash, this._trails] = [0, 1].map(() => {
                const canvas = L.DomUtil.create('canvas', 'wind-particle-layer leaflet-zoom-hide');
                map.getPane('overlayPane').append(canvas);
                return canvas;
            });
            map.on('moveend zoomend resize', this._rebuild, this);
            map.on('movestart zoomstart', this._freeze, this);
            this._rebuild();
        },

        onRemove(map) {
            this._freeze();
            map.off('moveend zoomend resize', this._rebuild, this);
            map.off('movestart zoomstart', this._freeze, this);
            this._wash.remove();
            this._trails.remove();
        },

        setMonth(next) {
            this._month = climate.months[next];
            this._drawWash();
            if (still) {
                this._drawStill();
            }
        },

        /** Stops the animation while nobody sees the map. */
        setRunning(isRunning) {
            this._running = isRunning;
            this._freeze();
            this._start();
        },

        _freeze() {
            cancelAnimationFrame(this._frame);
        },

        _start() {
            if (this._running && !still) {
                this._last = performance.now();
                this._frame = requestAnimationFrame(now => this._step(now));
            }
        },

        _rebuild() {
            this._freeze();
            const map = this._map;
            const {x: width, y: height} = map.getSize();
            const origin = map.containerPointToLayerPoint([0, 0]);
            [this._wash, this._trails].forEach(canvas => {
                canvas.width = width;
                canvas.height = height;
                L.DomUtil.setPosition(canvas, origin);
            });
            this._width = width;
            this._height = height;

            // In Web Mercator a row of pixels is one latitude and a column one longitude
            this._lats = Array.from({length: height + 1}, (_, y) => map.containerPointToLatLng([0, y]).lat);
            this._west = map.containerPointToLatLng([0, 0]).lng;
            this._degrees = (map.containerPointToLatLng([width, 0]).lng - this._west) / width;

            const count = Math.min(PARTICLES_MAX, Math.round((width * height) / PIXELS_PER_PARTICLE));
            this._particles = Array.from({length: count}, () => this._spawn({}));
            this._drawWash();
            if (still) {
                this._drawStill();
            }
            this._start();
        },

        _spawn(particle) {
            particle.x = Math.random() * this._width;
            particle.y = Math.random() * this._height;
            // Spread out, so that the whole field does not blink at once
            particle.age = Math.random() * PARTICLE_LIFE;
            return particle;
        },

        _sample(values, x, y) {
            return sampleGrid(climate, values, this._lats[Math.round(y)], this._west + x * this._degrees);
        },

        _drawWash() {
            const columns = Math.ceil(this._width / WASH_STEP);
            const rows = Math.ceil(this._height / WASH_STEP);
            const small = document.createElement('canvas');
            small.width = columns;
            small.height = rows;
            const ctx = small.getContext('2d');
            const image = ctx.createImageData(columns, rows);
            for (let row = 0; row < rows; row++) {
                for (let column = 0; column < columns; column++) {
                    const speed = this._sample(this._month.speed,
                        column * WASH_STEP, Math.min(row * WASH_STEP, this._height));
                    if (!Number.isNaN(speed)) {
                        image.data.set([...windFieldColor(speed), WASH_ALPHA], (row * columns + column) * 4);
                    }
                }
            }
            ctx.putImageData(image, 0, 0);
            const wash = this._wash.getContext('2d');
            wash.clearRect(0, 0, this._width, this._height);
            wash.drawImage(small, 0, 0, columns * WASH_STEP, rows * WASH_STEP);
        },

        _step(now) {
            // Independent of the frame rate, and a long stall moves nothing far
            const dt = Math.min(Math.max(now - this._last, 8), 50) / 16.67;
            this._last = now;

            const ctx = this._trails.getContext('2d');
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = `rgba(0,0,0,${PARTICLE_TRAIL_FADE})`;
            ctx.fillRect(0, 0, this._width, this._height);
            ctx.globalCompositeOperation = 'source-over';
            this._advance(ctx, dt);
            this._frame = requestAnimationFrame(next => this._step(next));
        },

        _advance(ctx, dt) {
            ctx.lineCap = 'round';
            this._particles.forEach(particle => {
                const {x, y} = particle;
                const isInside = x >= 0 && y >= 0 && x <= this._width && y <= this._height;
                const u = isInside ? this._sample(this._month.u, x, y) : NaN;
                particle.age += dt;
                if (Number.isNaN(u) || particle.age > PARTICLE_LIFE) {
                    this._spawn(particle);
                    if (!Number.isNaN(u)) particle.age = 0;
                    return;
                }
                const v = this._sample(this._month.v, x, y);
                particle.x = x + u * PARTICLE_SPEED * dt;
                particle.y = y - v * PARTICLE_SPEED * dt;

                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(particle.x, particle.y);
                ctx.lineWidth = PARTICLE_HALO_WIDTH;
                ctx.strokeStyle = `rgba(15,23,42,${PARTICLE_HALO_ALPHA})`;
                ctx.stroke();
                ctx.lineWidth = PARTICLE_WIDTH;
                ctx.strokeStyle = `rgb(${windParticleColor(Math.hypot(u, v)).join(',')})`;
                ctx.stroke();
            });
        },

        // Reduced motion: the streaks drawn once
        _drawStill() {
            const ctx = this._trails.getContext('2d');
            ctx.clearRect(0, 0, this._width, this._height);
            this._particles.forEach(particle => { this._spawn(particle).age = 0; });
            for (let step = 0; step < PARTICLE_STATIC_STEPS; step++) {
                this._advance(ctx, 1);
            }
        }
    });

    return new WindClimateLayer();
}
